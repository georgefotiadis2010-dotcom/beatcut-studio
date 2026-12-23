"""Footage library: uploaded clips plus videos placed in workspace/packs folders."""

import hashlib
import json
import re
import subprocess
import threading
from datetime import datetime, timezone
from fractions import Fraction
from pathlib import Path

import config
import store

VIDEO_EXTENSIONS = {".mp4", ".mov"}
DEFAULT_TAG = "my-footage"
HDR_TRANSFERS = {"arib-std-b67", "smpte2084"}  # HLG (iPhone) and PQ

_scan_lock = threading.Lock()


class ClipError(ValueError):
    """The file isn't a usable video."""


def clean_tag(tag: str) -> str:
    return re.sub(r"[\W_]+", "-", tag.lower()).strip("-") or DEFAULT_TAG


def clip_path(clip: dict) -> Path:
    return config.WORKSPACE_DIR / clip["file"]


def thumb_path(clip_id: str) -> Path:
    return config.THUMBS_DIR / f"{clip_id}.jpg"


def probe(path: Path) -> dict:
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_streams",
         "-show_format", "-of", "json", str(path)],
        capture_output=True,
        text=True,
    )
    info = json.loads(result.stdout or "{}")
    streams = info.get("streams")
    duration = float(info.get("format", {}).get("duration", 0))
    if result.returncode != 0 or not streams or duration <= 0:
        raise ClipError("This file couldn't be read as a video.")

    stream = streams[0]
    width, height = stream["width"], stream["height"]
    # Phones store portrait video sideways with a rotation flag.
    rotation = next(
        (d["rotation"] for d in stream.get("side_data_list", []) if "rotation" in d), 0
    )
    if round(abs(rotation)) % 180 == 90:
        width, height = height, width
    try:
        fps = float(Fraction(stream["avg_frame_rate"]))
    except (KeyError, ValueError, ZeroDivisionError):
        fps = 0.0
    return {
        "duration": round(duration, 3),
        "width": width,
        "height": height,
        "fps": round(fps, 2),
        "hdr": stream.get("color_transfer") in HDR_TRANSFERS,
    }


def make_thumbnail(path: Path, clip_id: str, duration: float) -> None:
    # A quarter of the way in avoids the black or shaky frames clips often open with.
    result = subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-y", "-ss", str(duration / 4),
         "-i", str(path), "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "4",
         str(thumb_path(clip_id))],
        capture_output=True,
    )
    if result.returncode != 0 or not thumb_path(clip_id).exists():
        raise ClipError("No frames could be read from this video.")


def add_clip(clip_id: str, path: Path, name: str, tag: str, source: str) -> dict:
    details = probe(path)
    make_thumbnail(path, clip_id, details["duration"])
    clip = {
        "id": clip_id,
        "name": name,
        "file": str(path.relative_to(config.WORKSPACE_DIR)),
        "pack_tag": clean_tag(tag),
        "source": source,
        "added_at": datetime.now(timezone.utc).isoformat(),
        **details,
    }
    store.save_clip(clip)
    return clip


def remove_clip(clip: dict) -> None:
    clip_path(clip).unlink(missing_ok=True)
    thumb_path(clip["id"]).unlink(missing_ok=True)
    store.delete_clip(clip["id"])


def list_clips() -> list[dict]:
    """All clips, newest first, after picking up changes made in Finder."""
    with _scan_lock:
        known = {clip["file"]: clip for clip in store.list_clips()}
        for file, clip in known.items():
            if not clip_path(clip).is_file():
                remove_clip(clip)
        for path in sorted(config.PACKS_DIR.glob("*/*")):
            file = str(path.relative_to(config.WORKSPACE_DIR))
            if (
                file in known
                or path.name.startswith(".")
                or path.suffix.lower() not in VIDEO_EXTENSIONS
            ):
                continue
            clip_id = hashlib.sha1(file.encode()).hexdigest()[:12]
            try:
                add_clip(clip_id, path, path.name, path.parent.name, "pack")
            except ClipError:
                continue  # may still be copying; it's tried again on the next scan
        return sorted(store.list_clips(), key=lambda c: c["added_at"], reverse=True)
