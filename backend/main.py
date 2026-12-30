"""BeatCut Studio API."""

import math
import shutil
import subprocess
import tempfile
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal, get_args

from fastapi import APIRouter, FastAPI, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from pydantic import BaseModel, Field, field_validator

import analysis
import clips
import config
import lyrics
import renders
import store
from style import SONG_FIELDS, CaptionStyle, Style, as_template, complete

VALID_LOOKS = set(get_args(CaptionStyle))
MAX_TRIM_SNAPSHOTS = 25


def _trim_key(start: float, end: float) -> str:
    return f"{start:.1f}-{end:.1f}"


def _pinned_trim_keys(project: dict) -> set[str]:
    """Timeframe keys bookmarked by `saved_parts` so LRU eviction keeps them."""
    raw = project.get("saved_parts")
    if not isinstance(raw, list):
        return set()
    pinned: set[str] = set()
    for part in raw:
        if (
            isinstance(part, dict)
            and isinstance(part.get("start"), (int, float))
            and isinstance(part.get("end"), (int, float))
            and math.isfinite(part["start"])
            and math.isfinite(part["end"])
        ):
            pinned.add(_trim_key(float(part["start"]), float(part["end"])))
    return pinned


def _touch_snapshot(project: dict, key: str, updates: dict) -> None:
    """Merge updates into a timeframe snapshot and mark it most recently used.

    Unpinned entries are LRU-capped at MAX_TRIM_SNAPSHOTS; bookmarked saved_parts
    are always retained.
    """
    raw = project.get("trim_snapshots")
    snapshots: dict = dict(raw) if isinstance(raw, dict) else {}
    entry = dict(snapshots.pop(key, None) or {})
    entry.update(updates)
    snapshots[key] = entry
    pinned = _pinned_trim_keys(project)
    unpinned_count = sum(1 for k in snapshots if k not in pinned)
    if unpinned_count > MAX_TRIM_SNAPSHOTS:
        for candidate in list(snapshots.keys()):
            if unpinned_count <= MAX_TRIM_SNAPSHOTS:
                break
            if candidate in pinned:
                continue
            del snapshots[candidate]
            unpinned_count -= 1
    project["trim_snapshots"] = snapshots


def _snapshot_lyrics(project: dict, data: dict | None) -> None:
    if data and data.get("trim_start") is not None and data.get("trim_end") is not None:
        _touch_snapshot(project, _trim_key(data["trim_start"], data["trim_end"]), {"lyrics": data})


def _snapshot_variations(
    project: dict,
    start: float | None,
    end: float | None,
    variations: list[dict],
    active: int,
) -> None:
    if start is not None and end is not None and variations:
        _touch_snapshot(
            project,
            _trim_key(start, end),
            {"variations": variations, "active_variation": active},
        )


def _complete_project(project: dict | None) -> dict:
    if project is None:
        raise HTTPException(404, "Project not found.")
    project["style"] = complete(project.get("style", {}))
    return project

AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a"}

config.prefer_full_ffmpeg()


@asynccontextmanager
async def lifespan(_: FastAPI):
    config.ensure_workspace()
    # Left behind if the app was closed while making a video.
    for partial in config.RENDERS_DIR.glob("*.partial.mp4"):
        partial.unlink()
    yield


app = FastAPI(title="BeatCut Studio", lifespan=lifespan)
# The app is always running, so make sure other websites can't use it:
# they may link to it, but not send it changes or pose as this address.
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


@app.middleware("http")
async def block_other_sites(request, call_next):
    site = request.headers.get("sec-fetch-site")
    if request.method not in ("GET", "HEAD") and site in ("cross-site", "same-site"):
        return JSONResponse({"detail": "Requests from other websites aren't allowed."}, 403)
    return await call_next(request)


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
        result = analysis.analyze(path)
        project = {
            "id": project_id,
            "name": Path(name).stem,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "audio_file": path.name,
            **result,
            # Kept so tempo changes always start from the original detection.
            "detected": {key: result[key] for key in ("bpm", "beats", "downbeats")},
            "tempo_factor": 1,
            "trim_start": None,
            "trim_end": None,
            "style": Style().model_dump(),
        }
        store.save_project(project)
    except analysis.AudioError as error:
        path.unlink(missing_ok=True)
        raise HTTPException(422, str(error)) from error
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return project



def require_project(project_id: str) -> dict:
    return _complete_project(store.get_project(project_id))


@api.get("/projects")
def list_projects() -> list[dict]:
    projects = sorted(store.list_projects(), key=lambda p: p["created_at"], reverse=True)
    return [{"id": p["id"], "name": p["name"]} for p in projects]


@api.get("/projects/{project_id}")
def get_project(project_id: str) -> dict:
    return require_project(project_id)


class Name(BaseModel):
    name: str = Field(min_length=1, max_length=100)


@api.put("/projects/{project_id}/name")
def rename_project(project_id: str, body: Name) -> dict:
    if store.update_project(project_id, {"name": body.name}) is None:
        raise HTTPException(404, "Project not found.")
    return {"id": project_id, "name": body.name}


@api.delete("/projects/{project_id}")
def delete_project(project_id: str) -> dict:
    """Removes the song and its videos. Footage is shared, so it stays."""
    project = require_project(project_id)
    if renders.is_running(project_id):
        raise HTTPException(409, "This song's videos are still being made. Stop them first.")
    for path in renders.finished(project_id).values():
        renders.remove(path)
    remove_cover(project_id)
    (config.AUDIO_DIR / project["audio_file"]).unlink(missing_ok=True)
    store.delete_project(project_id)
    return {"deleted": project_id}


@api.get("/projects/{project_id}/audio")
def get_audio(project_id: str) -> FileResponse:
    path = config.AUDIO_DIR / require_project(project_id)["audio_file"]
    if not path.is_file():
        raise HTTPException(404, "This project's audio file is missing.")
    return FileResponse(path)


class Trim(BaseModel):
    start: float
    end: float


@api.put("/projects/{project_id}/trim")
def set_trim(project_id: str, trim: Trim) -> dict:
    duration = require_project(project_id)["duration_sec"]
    if not 0 <= trim.start < trim.end <= duration:
        raise HTTPException(422, "The trim must sit inside the song.")
    new_key = _trim_key(trim.start, trim.end)

    def apply(project: dict) -> None:
        old_start, old_end = project.get("trim_start"), project.get("trim_end")
        old_key = (
            _trim_key(old_start, old_end)
            if old_start is not None and old_end is not None
            else None
        )
        if old_key is not None and old_key != new_key:
            _snapshot_lyrics(project, project.get("lyrics"))
            old_variations = project.get("variations")
            if isinstance(old_variations, list) and old_variations:
                old_active = min(
                    int(project.get("active_variation") or 0),
                    max(0, len(old_variations) - 1),
                )
                _snapshot_variations(project, old_start, old_end, old_variations, old_active)

        project["trim_start"] = trim.start
        project["trim_end"] = trim.end

        if old_key != new_key:
            raw_snaps = project.get("trim_snapshots")
            snap = raw_snaps.get(new_key) if isinstance(raw_snaps, dict) else None
            if isinstance(snap, dict):
                # Restore saved state for this timeframe without wiping work when absent.
                if snap.get("lyrics") is not None:
                    project["lyrics"] = snap["lyrics"]
                if isinstance(snap.get("variations"), list) and snap["variations"]:
                    restored_vars = snap["variations"]
                    restored_active = min(
                        max(0, int(snap.get("active_variation") or 0)),
                        max(0, len(restored_vars) - 1),
                    )
                    project["variations"] = restored_vars
                    project["active_variation"] = restored_active
                _touch_snapshot(project, new_key, {})

    return _complete_project(store.mutate_project(project_id, apply))


class Tempo(BaseModel):
    factor: Literal[0.5, 1, 2]


@api.put("/projects/{project_id}/tempo")
def set_tempo(project_id: str, tempo: Tempo) -> dict:
    detected = require_project(project_id)["detected"]
    return _complete_project(
        store.update_project(project_id, analysis.scale_tempo(detected, tempo.factor))
    )



@api.put("/projects/{project_id}/style")
def set_style(project_id: str, style: Style) -> dict:
    updated = store.update_project(project_id, {"style": style.model_dump()})
    if updated is None:
        raise HTTPException(404, "Project not found.")
    return updated["style"]


@api.post("/projects/{project_id}/cover")
def upload_cover(project_id: str, file: UploadFile) -> dict:
    """Stored as a plain JPEG, which also drops any location data in the photo."""
    old_cover = require_project(project_id).get("cover")
    name = f"{project_id}-{uuid.uuid4().hex[:6]}.jpg"
    target = config.COVERS_DIR / name
    with tempfile.NamedTemporaryFile(suffix=Path(file.filename or "").suffix) as temp:
        shutil.copyfileobj(file.file, temp)
        temp.flush()
        result = subprocess.run(
            ["ffmpeg", "-v", "error", "-nostdin", "-y", "-i", temp.name, "-frames:v", "1",
             "-map_metadata", "-1", "-vf", "scale='min(1600,iw)':-2", "-q:v", "2",
             str(target)],
            capture_output=True,
        )
    if result.returncode != 0 or not target.exists():
        raise HTTPException(422, "This file couldn't be read as an image. Try a JPG or PNG.")
    if store.update_project(project_id, {"cover": name}) is None:
        target.unlink(missing_ok=True)
        raise HTTPException(404, "Project not found.")
    if old_cover and old_cover != name:
        (config.COVERS_DIR / old_cover).unlink(missing_ok=True)
    return {"cover": name}


def remove_cover(project_id: str) -> None:
    if old := (store.get_project(project_id) or {}).get("cover"):
        (config.COVERS_DIR / old).unlink(missing_ok=True)


@api.get("/projects/{project_id}/cover")
def get_cover(project_id: str) -> FileResponse:
    cover = require_project(project_id).get("cover")
    if not cover or not (config.COVERS_DIR / cover).is_file():
        raise HTTPException(404, "This project has no cover art.")
    return FileResponse(config.COVERS_DIR / cover)


class TranscribeRequest(BaseModel):
    project_id: str
    model: Literal["base", "small", "medium"] = "small"
    whole_song: bool = False


@api.post("/lyrics/transcribe")
def transcribe_lyrics(request: TranscribeRequest) -> dict:
    project = require_project(request.project_id)
    start, end = project["trim_start"], project["trim_end"]
    if request.whole_song:
        start, end = 0.0, project["duration_sec"]
    if start is None or end is None:
        raise HTTPException(422, "Choose a section of the song first.")
    try:
        words = lyrics.transcribe(
            config.AUDIO_DIR / project["audio_file"], start, end, request.model
        )
    except lyrics.TranscriptionError as error:
        raise HTTPException(500, str(error)) from error
    result_holder: dict = {}

    def apply(project_doc: dict) -> None:
        old = project_doc.get("lyrics")
        saved = {"words": words, "trim_start": start, "trim_end": end, "edited": False}
        if old and old["trim_start"] <= start and old["trim_end"] >= end:
            if _trim_key(old["trim_start"], old["trim_end"]) != _trim_key(start, end):
                _snapshot_lyrics(project_doc, old)
            # Redoing one section keeps the lyrics already made for the rest of the song.
            saved = lyrics.replace_section(old, words, start, end)
        elif old:
            _snapshot_lyrics(project_doc, old)
        project_doc["lyrics"] = saved
        _snapshot_lyrics(project_doc, saved)
        result_holder["saved"] = saved

    if store.mutate_project(project["id"], apply) is None:
        raise HTTPException(404, "Project not found.")
    return result_holder["saved"]


class Word(BaseModel):
    word: str
    start: float = Field(ge=0)
    end: float
    confidence: float | None = Field(default=None, ge=0, le=1)
    break_before: bool | None = None


def _dump_word(word: Word) -> dict:
    dumped = word.model_dump(exclude_none=True)
    if not dumped.get("break_before"):
        dumped.pop("break_before", None)
    return dumped


class SaveLyricsRequest(BaseModel):
    project_id: str
    words: list[Word]
    # The section these words were timed against.
    trim_start: float
    trim_end: float


@api.post("/lyrics/save")
def save_lyrics(request: SaveLyricsRequest) -> dict:
    require_project(request.project_id)
    if request.trim_end <= request.trim_start:
        raise HTTPException(422, "The lyrics section must have a positive length.")
    length = request.trim_end - request.trim_start
    if any(not w.start < w.end <= length + 0.01 for w in request.words):
        raise HTTPException(422, "A word's timing falls outside the selected section.")
    saved = {
        "words": [
            _dump_word(w)
            for w in sorted(request.words, key=lambda w: w.start)
        ],
        "trim_start": request.trim_start,
        "trim_end": request.trim_end,
        "edited": True,
    }

    def apply(project_doc: dict) -> None:
        old = project_doc.get("lyrics")
        if old and _trim_key(old["trim_start"], old["trim_end"]) != _trim_key(
            request.trim_start, request.trim_end
        ):
            _snapshot_lyrics(project_doc, old)
        project_doc["lyrics"] = saved
        _snapshot_lyrics(project_doc, saved)

    if store.mutate_project(request.project_id, apply) is None:
        raise HTTPException(404, "Project not found.")
    return saved



@api.post("/clips/upload")
def upload_clips(files: list[UploadFile], pack_tag: str = Form(clips.DEFAULT_TAG)) -> dict:
    """Add several clips; a bad file is reported without rejecting the others."""
    added, errors = [], []
    for file in files:
        name = Path(file.filename or "").name
        extension = Path(name).suffix.lower()
        if extension not in clips.VIDEO_EXTENSIONS:
            errors.append({"name": name, "detail": "Only .mp4, .mov or .webm files work here."})
            continue
        clip_id = uuid.uuid4().hex[:12]
        path = config.CLIPS_DIR / f"{clip_id}{extension}"
        try:
            with path.open("wb") as out:
                shutil.copyfileobj(file.file, out)
            added.append(clips.add_clip(clip_id, path, name, pack_tag, "upload"))
        except clips.ClipError as error:
            path.unlink(missing_ok=True)
            errors.append({"name": name, "detail": str(error)})
        except Exception:
            path.unlink(missing_ok=True)
            raise
    return {"clips": added, "errors": errors}


@api.get("/clips/list")
def list_clips() -> list[dict]:
    return clips.list_clips()


def require_clip(clip_id: str) -> dict:
    clip = store.get_clip(clip_id)
    if clip is None:
        raise HTTPException(404, "Clip not found.")
    return clip


@api.get("/clips/{clip_id}/thumb")
def get_thumbnail(clip_id: str) -> FileResponse:
    return FileResponse(clips.thumb_path(require_clip(clip_id)["id"]))


@api.get("/clips/{clip_id}/preview")
def get_preview(clip_id: str) -> FileResponse:
    """A playable copy for the live preview. Made the first time it is asked for."""
    try:
        return FileResponse(clips.ensure_preview(require_clip(clip_id)), media_type="video/mp4")
    except clips.ClipError as error:
        raise HTTPException(422, str(error)) from error


@api.delete("/clips/{clip_id}")
def delete_clip(clip_id: str) -> dict:
    clips.remove_clip(require_clip(clip_id))
    return {"deleted": clip_id}



class Template(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    style: Style


@api.get("/templates")
def list_templates() -> list[dict]:
    # Filled in like projects, so old templates keep working as settings are added.
    return [
        {**t, "style": {k: v for k, v in complete(t["style"]).items() if k not in SONG_FIELDS}}
        for t in sorted(store.list_templates(), key=lambda t: t["name"].lower())
    ]


@api.post("/templates")
def add_template(template: Template) -> dict:
    saved = {"id": uuid.uuid4().hex[:12], "name": template.name, "style": as_template(template.style)}
    store.save_template(saved)
    return saved


@api.delete("/templates/{template_id}")
def delete_template(template_id: str) -> dict:
    store.delete_template(template_id)
    return {"deleted": template_id}


class Board(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    clips: list[str] = []


@api.get("/boards")
def list_boards() -> list[dict]:
    return sorted(store.list_boards(), key=lambda b: b["name"].lower())


@api.post("/boards")
def add_board(board: Board) -> dict:
    saved = {"id": uuid.uuid4().hex[:12], **board.model_dump()}
    store.save_board(saved)
    return saved


@api.put("/boards/{board_id}")
def save_board(board_id: str, board: Board) -> dict:
    if all(b["id"] != board_id for b in store.list_boards()):
        raise HTTPException(404, "Board not found.")
    saved = {"id": board_id, **board.model_dump()}
    store.save_board(saved)
    return saved


@api.delete("/boards/{board_id}")
def delete_board(board_id: str) -> dict:
    """Removes the board only; its clips stay in the library."""
    store.delete_board(board_id)
    return {"deleted": board_id}


class ClipChoice(BaseModel):
    excluded: list[str]


class Shot(BaseModel):
    clip: str
    start: float = Field(ge=0)
    duration: float | None = Field(default=None, gt=0)
    speed: float | None = Field(default=None, gt=0)
    reverse: bool | None = None
    freeze: bool | None = None
    filter: str | None = None
    pan_x: float | None = None


class Variation(BaseModel):
    hook: str = Field("", max_length=120)
    look: str
    color: str | None = None
    invert: bool | None = None
    bars: bool | None = None
    bar_mode: str | None = None
    show: str | None = None
    filter: str | None = None
    dots_size: float | None = None
    dots_color: str | None = None
    monitor_scheme: str | None = None
    phosphor_scheme: str | None = None
    phosphor_mode: str | None = None
    phosphor_density: str | None = None
    flash_mode: str | None = None
    flash_glow: float | None = None
    filter_intensity: float | None = None
    starred: bool | None = None
    shots: list[Shot]


class Variations(BaseModel):
    variations: list[Variation] = Field(max_length=50)
    active: int = Field(0, ge=0)


@api.put("/projects/{project_id}/variations")
def save_variations(project_id: str, body: Variations) -> dict:
    """The versions on screen, so a render matches the preview."""
    require_project(project_id)
    saved = []
    for item in body.variations:
        if item.look not in VALID_LOOKS:
            raise HTTPException(422, f"Unknown caption style: {item.look}")
        saved.append(item.model_dump(exclude_none=True))
    active = min(body.active, max(0, len(saved) - 1))

    def apply(project_doc: dict) -> None:
        project_doc["variations"] = saved
        project_doc["active_variation"] = active
        _snapshot_variations(
            project_doc,
            project_doc.get("trim_start"),
            project_doc.get("trim_end"),
            saved,
            active,
        )

    if store.mutate_project(project_id, apply) is None:
        raise HTTPException(404, "Project not found.")
    return {"variations": saved, "active": active}


class SavedPart(BaseModel):
    id: str
    name: str
    start: float
    end: float
    created_at: float | None = None

    @field_validator("id")
    @classmethod
    def _clean_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not 1 <= len(cleaned) <= 32:
            raise ValueError("Part id must be 1 to 32 characters.")
        return cleaned

    @field_validator("name")
    @classmethod
    def _clean_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not 1 <= len(cleaned) <= 60:
            raise ValueError("Part name must be 1 to 60 characters.")
        return cleaned


class SavedParts(BaseModel):
    parts: list[SavedPart] = Field(max_length=50)


@api.put("/projects/{project_id}/parts")
def set_saved_parts(project_id: str, body: SavedParts) -> dict:
    """Save bookmarked song parts; their timeframe snapshots stay pinned."""
    duration = float(require_project(project_id)["duration_sec"])
    seen_ids: set[str] = set()
    cleaned: list[dict] = []
    for part in body.parts:
        if part.id in seen_ids:
            raise HTTPException(422, f"Duplicate part id: {part.id}")
        seen_ids.add(part.id)
        if not (math.isfinite(part.start) and math.isfinite(part.end)):
            raise HTTPException(422, "Part bounds must be finite numbers.")
        if part.created_at is not None and not math.isfinite(part.created_at):
            raise HTTPException(422, "Part created_at must be a finite number.")
        if part.start < 0 or part.end > duration + 0.05:
            raise HTTPException(422, "Each saved part must sit inside the song.")
        start = max(0.0, float(part.start))
        end = min(duration, float(part.end))
        if not start < end:
            raise HTTPException(422, "Each saved part must have a positive length.")
        item = part.model_dump(exclude_none=True)
        item["start"] = start
        item["end"] = end
        cleaned.append(item)

    def apply(project_doc: dict) -> None:
        project_doc["saved_parts"] = cleaned
        # Capture the active trim's live state if bookmarking it on a legacy project.
        pinned = _pinned_trim_keys(project_doc)
        cur_start, cur_end = project_doc.get("trim_start"), project_doc.get("trim_end")
        if cur_start is not None and cur_end is not None:
            cur_key = _trim_key(float(cur_start), float(cur_end))
            if cur_key in pinned:
                cur_lyrics = project_doc.get("lyrics")
                if (
                    isinstance(cur_lyrics, dict)
                    and cur_lyrics.get("trim_start") is not None
                    and cur_lyrics.get("trim_end") is not None
                    and _trim_key(float(cur_lyrics["trim_start"]), float(cur_lyrics["trim_end"])) == cur_key
                ):
                    _snapshot_lyrics(project_doc, cur_lyrics)
                cur_vars = project_doc.get("variations")
                if isinstance(cur_vars, list) and cur_vars:
                    cur_active = min(
                        max(0, int(project_doc.get("active_variation") or 0)),
                        len(cur_vars) - 1,
                    )
                    _snapshot_variations(project_doc, float(cur_start), float(cur_end), cur_vars, cur_active)

    return _complete_project(store.mutate_project(project_id, apply))


@api.put("/projects/{project_id}/clips")
def set_excluded_clips(project_id: str, choice: ClipChoice) -> dict:
    """Stores what's left out, so clips added later are included by default."""
    if store.update_project(project_id, {"excluded_clips": choice.excluded}) is None:
        raise HTTPException(404, "Project not found.")
    return {"excluded": choice.excluded}


class RenderRequest(BaseModel):
    project_id: str
    draft: bool = False


@api.post("/render")
def start_render(request: RenderRequest) -> dict:
    try:
        return renders.start(require_project(request.project_id), request.draft)
    except renders.RenderRefused as error:
        raise HTTPException(409, str(error)) from error


@api.get("/render/{project_id}")
def render_status(project_id: str) -> dict:
    return renders.status(require_project(project_id))


class ExportRequest(BaseModel):
    numbers: list[int] | None = None  # every preview if left out


@api.post("/render/{project_id}/export")
def export_previews(project_id: str, request: ExportRequest) -> dict:
    try:
        return renders.export(require_project(project_id), request.numbers)
    except renders.RenderRefused as error:
        raise HTTPException(409, str(error)) from error


@api.get("/render/{project_id}/{number}/shots")
def list_shots(project_id: str, number: int) -> list[dict]:
    recipe = renders.recipe_for(require_project(project_id)["id"], number)
    if recipe is None:
        raise HTTPException(404, "This video's shots weren't saved.")
    at, shots = 0.0, []
    for shot, length in zip(recipe["shots"], recipe["plan"]):
        shots.append({"clip": shot["clip"], "at": round(at, 3), "length": round(length, 3)})
        at += length
    return shots


class SwapRequest(BaseModel):
    shot: int
    clip_id: str


@api.post("/render/{project_id}/{number}/swap")
def swap_shot(project_id: str, number: int, request: SwapRequest) -> dict:
    try:
        return renders.swap(require_project(project_id), number, request.shot, request.clip_id)
    except renders.RenderRefused as error:
        raise HTTPException(409, str(error)) from error


@api.post("/render/{project_id}/cancel")
def cancel_render(project_id: str) -> dict:
    project = require_project(project_id)
    renders.cancel(project_id)
    return renders.status(project)


@api.get("/render/{project_id}/{number}/thumb")
def render_thumbnail(project_id: str, number: int) -> FileResponse:
    thumb = renders.thumbnail(require_project(project_id)["id"], number)
    if thumb is None:
        raise HTTPException(404, "Video not found.")
    return FileResponse(thumb)


@api.post("/render/{project_id}/{number}/reveal")
def reveal_render(project_id: str, number: int) -> dict:
    """Show a finished video in Finder."""
    path = renders.video_file(require_project(project_id)["id"], number)
    if not path.is_file():
        raise HTTPException(404, "Video not found.")
    subprocess.run(["open", "-R", str(path)], check=False)
    return {"shown": path.name}


app.include_router(api)
# The folder is created at startup, after this line runs.
app.mount("/renders", StaticFiles(directory=config.RENDERS_DIR, check_dir=False))
# The built interface, so the whole app is at one address. Goes last: it catches everything else.
app.mount("/", StaticFiles(directory=config.ROOT_DIR / "frontend/dist", html=True, check_dir=False))
