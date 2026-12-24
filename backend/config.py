"""Paths and environment setup shared by the backend."""

import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent

# Local storage. Override with BEATCUT_WORKSPACE to keep media elsewhere.
WORKSPACE_DIR = Path(
    os.environ.get("BEATCUT_WORKSPACE", ROOT_DIR / "workspace")
).expanduser()
AUDIO_DIR = WORKSPACE_DIR / "audio"
CLIPS_DIR = WORKSPACE_DIR / "clips"
THUMBS_DIR = CLIPS_DIR / "thumbs"
PREVIEWS_DIR = CLIPS_DIR / "previews"
PACKS_DIR = WORKSPACE_DIR / "packs"
RENDERS_DIR = WORKSPACE_DIR / "renders"
COVERS_DIR = WORKSPACE_DIR / "covers"
PROJECTS_FILE = WORKSPACE_DIR / "projects.json"
CLIPS_FILE = WORKSPACE_DIR / "clips.json"
BOARDS_FILE = WORKSPACE_DIR / "boards.json"
TEMPLATES_FILE = WORKSPACE_DIR / "templates.json"

# Homebrew's regular ffmpeg lacks libass, which caption burn-in needs.
# ffmpeg-full has it but is keg-only, so put it ahead of the regular build.
FFMPEG_FULL_BIN = Path("/opt/homebrew/opt/ffmpeg-full/bin")


def prefer_full_ffmpeg() -> None:
    if FFMPEG_FULL_BIN.is_dir():
        os.environ["PATH"] = os.pathsep.join(
            [str(FFMPEG_FULL_BIN), os.environ.get("PATH", "")]
        )


def ensure_workspace() -> None:
    for directory in (AUDIO_DIR, THUMBS_DIR, PREVIEWS_DIR, PACKS_DIR, RENDERS_DIR, COVERS_DIR):
        directory.mkdir(parents=True, exist_ok=True)
    for file in (PROJECTS_FILE, CLIPS_FILE, BOARDS_FILE, TEMPLATES_FILE):
        if not file.exists():
            file.write_text("{}\n")
