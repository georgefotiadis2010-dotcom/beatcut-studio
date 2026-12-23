"""BeatCut Studio API."""

import shutil
import subprocess
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, FastAPI, HTTPException, UploadFile

import analysis
import config
import store

AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a"}

config.prefer_full_ffmpeg()


@asynccontextmanager
async def lifespan(_: FastAPI):
    config.ensure_workspace()
    yield


app = FastAPI(title="BeatCut Studio", lifespan=lifespan)
api = APIRouter(prefix="/api")


def run_tool(path: str, *args: str) -> str | None:
    """Return a tool's stdout, or None if it can't be run."""
    try:
        result = subprocess.run(
            [path, "-hide_banner", *args],
            capture_output=True,
            text=True,
            timeout=15,
            check=True,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return result.stdout


def tool_version(path: str | None) -> str | None:
    output = run_tool(path, "-version") if path else None
    # First line looks like: "ffmpeg version 9.1 Copyright (c) ..."
    words = output.split() if output else []
    return words[2] if len(words) > 2 else None


def has_ass_filter(path: str | None) -> bool:
    output = run_tool(path, "-filters") if path else None
    return any(
        line.split()[1:2] == ["ass"] for line in (output or "").splitlines()
    )


@app.get("/health")
@api.get("/health")
def health() -> dict:
    ffmpeg = shutil.which("ffmpeg")
    ffprobe = shutil.which("ffprobe")
    ffmpeg_version = tool_version(ffmpeg)
    ffprobe_version = tool_version(ffprobe)
    return {
        "status": "ok",
        "ffmpeg_ok": ffmpeg_version is not None,
        "ffmpeg_version": ffmpeg_version,
        "ffmpeg_path": ffmpeg,
        "ffprobe_ok": ffprobe_version is not None,
        "ffprobe_version": ffprobe_version,
        "ffprobe_path": ffprobe,
        "captions_ok": has_ass_filter(ffmpeg),
    }


# A plain def, so FastAPI runs the slow analysis in a worker thread.
@api.post("/audio/upload")
def upload_audio(file: UploadFile) -> dict:
    name = Path(file.filename or "").name
    extension = Path(name).suffix.lower()
    if extension not in AUDIO_EXTENSIONS:
        raise HTTPException(415, "Upload an .mp3, .wav or .m4a file.")

    project_id = uuid.uuid4().hex[:12]
    path = config.AUDIO_DIR / f"{project_id}{extension}"
    try:
        with path.open("wb") as out:
            shutil.copyfileobj(file.file, out)
        project = {
            "id": project_id,
            "name": Path(name).stem,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "audio_file": path.name,
            **analysis.analyze(path),
        }
        store.save_project(project)
    except analysis.AudioError as error:
        path.unlink(missing_ok=True)
        raise HTTPException(422, str(error)) from error
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return project


app.include_router(api)
