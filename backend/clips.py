"""Footage library: uploaded clips plus videos placed in workspace/packs folders."""

import hashlib
import json
import re
import subprocess
import threading
from datetime import datetime, timezone
from fractions import Fraction
from pathlib import Path

import numpy as np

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


def preview_path(clip_id: str) -> Path:
    return config.PREVIEWS_DIR / f"{clip_id}.mp4"


_preview_lock = threading.Lock()


def ensure_preview(clip: dict) -> Path:
    """A small H.264 copy the page can play. The original file is left alone."""
    source = clip_path(clip)
    out = preview_path(clip["id"])
    if out.is_file() and out.stat().st_mtime >= source.stat().st_mtime:
        return out
    with _preview_lock:
        if out.is_file() and out.stat().st_mtime >= source.stat().st_mtime:
            return out
        config.PREVIEWS_DIR.mkdir(parents=True, exist_ok=True)
        partial = out.with_suffix(".partial.mp4")
        filters = ["scale=-2:960", "fps=30"]
        if clip.get("hdr"):
            filters = [
                "scale=-2:960",
                "setparams=color_primaries=bt2020:colorspace=bt2020nc:range=tv",
                "zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709",
                "tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv",
                "fps=30",
            ]
        result = subprocess.run(
            ["ffmpeg", "-v", "error", "-nostdin", "-y", "-i", str(source),
             "-an", "-vf", ",".join(filters), "-c:v", "libx264", "-preset", "veryfast",
             "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(partial)],
            capture_output=True,
        )
        if result.returncode != 0 or not partial.is_file():
            partial.unlink(missing_ok=True)
            raise ClipError("This clip couldn't be prepared for preview.")
        partial.replace(out)
        return out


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


# Where each color family ends, in degrees around the color wheel.
HUES = [(16, "red"), (42, "orange"), (68, "yellow"), (160, "green"), (195, "teal"),
        (255, "blue"), (290, "purple"), (342, "pink"), (361, "red")]


def main_color(clip_id: str) -> str:
    """The color family that stands out most in the clip's thumbnail."""
    result = subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-i", str(thumb_path(clip_id)),
         "-vf", "scale=48:48", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"],
        capture_output=True,
    )
    pixels = np.frombuffer(result.stdout, np.uint8).reshape(-1, 3) / 255
    if not len(pixels):
        return "mono"
    high, low = pixels.max(1), pixels.min(1)
    chroma = high - low
    if chroma.mean() < 0.07:
        return "mono"
    r, g, b = pixels.T
    safe = np.where(chroma == 0, 1, chroma)
    hue = np.select(
        [high == r, high == g], [((g - b) / safe) % 6, (b - r) / safe + 2], (r - g) / safe + 4
    ) * 60
    # Vivid pixels count for more than dull ones.
    totals: dict[str, float] = {}
    start = 0
    for end, name in HUES:
        inside = (hue >= start) & (hue < end)
        totals[name] = totals.get(name, 0) + float(chroma[inside].sum())
        start = end
    return max(totals, key=totals.get)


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
        "color": main_color(clip_id),
        **details,
    }
    store.save_clip(clip)
    return clip


def remove_clip(clip: dict) -> None:
    clip_path(clip).unlink(missing_ok=True)
    thumb_path(clip["id"]).unlink(missing_ok=True)
    preview_path(clip["id"]).unlink(missing_ok=True)
    store.delete_clip(clip["id"])


def list_clips() -> list[dict]:
    """All clips, newest first, after picking up changes made in Finder."""
    with _scan_lock:
        known = {clip["file"]: clip for clip in store.list_clips()}
        for file, clip in known.items():
            if not clip_path(clip).is_file():
                remove_clip(clip)
            elif "color" not in clip:  # added before clips had colors
                store.save_clip({**clip, "color": main_color(clip["id"])})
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
