"""Background generation of a project's video variants, one batch at a time."""

import logging
import math
import random
import re
import shutil
import subprocess
import tempfile
import threading
from datetime import datetime, timezone
from pathlib import Path

import clips
import config
import engine
import store

MIN_FREE_BYTES = 1_000_000_000  # always left for the rest of the Mac
MAX_BYTES_PER_SEC = 2_000_000  # the video bitrate limit

_lock = threading.Lock()
_jobs: dict[str, dict] = {}  # latest job per project; lost on restart, which is fine
_cancel = threading.Event()  # only one batch runs at a time


class RenderRefused(ValueError):
    """The batch can't start; the message says why."""


def video_file(project_id: str, number: int) -> Path:
    return config.RENDERS_DIR / f"{project_id}_v{number}.mp4"


def finished(project_id: str) -> dict[int, Path]:
    """The project's videos by version number, in order."""
    found = {}
    for path in config.RENDERS_DIR.glob(f"{project_id}_v*.mp4"):
        if match := re.fullmatch(r".*_v(\d+)\.mp4", path.name):
            found[int(match[1])] = path
    return dict(sorted(found.items()))


def remove(path: Path) -> None:
    path.unlink(missing_ok=True)
    path.with_suffix(".jpg").unlink(missing_ok=True)


def thumbnail(project_id: str, number: int) -> Path | None:
    """A small still from a finished video, made the first time it's asked for."""
    video = video_file(project_id, number)
    if not video.is_file():
        return None
    thumb = video.with_suffix(".jpg")
    if not thumb.is_file() or thumb.stat().st_mtime < video.stat().st_mtime:
        subprocess.run(
            ["ffmpeg", "-v", "error", "-nostdin", "-y", "-ss", "1", "-i", video,
             "-frames:v", "1", "-vf", "scale=120:-2", "-q:v", "4", thumb],
            capture_output=True,
        )
    return thumb if thumb.is_file() else None


def cancel(project_id: str) -> None:
    job = _jobs.get(project_id)
    if job and job["state"] == "running":
        _cancel.set()


def _check_space(project: dict) -> None:
    count = project["style"]["variant_count"]
    length = project["trim_end"] - project["trim_start"]
    replaced = sum(p.stat().st_size for n, p in finished(project["id"]).items() if n <= count)
    needed = max(0, count * length * MAX_BYTES_PER_SEC - replaced) + MIN_FREE_BYTES
    free = shutil.disk_usage(config.WORKSPACE_DIR).free
    if free < needed:
        raise RenderRefused(
            f"{count} video{'s' if count > 1 else ''} could need up to {needed / 1e9:.1f} GB of space "
            f"and your Mac has {free / 1e9:.1f} GB. Make fewer videos or free up some space."
        )


def _caption_words(project: dict) -> list[dict]:
    """The lyrics re-timed to the current trim, in case it moved after transcribing."""
    lyrics = project.get("lyrics")
    if not lyrics:
        return []
    length = project["trim_end"] - project["trim_start"]
    shift = lyrics["trim_start"] - project["trim_start"]
    words = []
    for word in lyrics["words"]:
        start, end = max(0.0, word["start"] + shift), min(length, word["end"] + shift)
        if end - start >= 0.05:
            words.append({"word": word["word"], "start": start, "end": end})
    return words


def look_for(style: dict, number: int) -> tuple[str, str]:
    """The hook and caption style for one version.

    Both take turns. Each time the pairs would start repeating, the styles shift
    by one, so every hook meets every style if there are enough versions.
    """
    hooks = [h for h in [style["hook_text"], *style["more_hooks"]] if h.strip()] or [""]
    looks = style["caption_styles"]
    turn = number - 1
    shift = turn // math.lcm(len(hooks), len(looks))
    return hooks[turn % len(hooks)], looks[(turn + shift) % len(looks)]


def start(project: dict) -> dict:
    if project["trim_start"] is None or project["trim_end"] is None:
        raise RenderRefused("Choose a section of the song in the Audio tab first.")
    excluded = set(project.get("excluded_clips", []))
    footage = [c for c in clips.list_clips() if c["id"] not in excluded]
    if not footage:
        raise RenderRefused("Add or select at least one clip in the Footage tab first.")
    if project["style"]["ending"] and not project.get("cover"):
        raise RenderRefused("Add your cover art under Ending in the Style tab, or turn the ending off.")
    _check_space(project)

    wants_lyrics = project["style"]["show"] in ("both", "lyrics")
    words = _caption_words(project) if wants_lyrics else []
    job = {
        "state": "running",
        "current": 1,
        "total": project["style"]["variant_count"],
        "progress": 0.0,
        "error": None,
        "note": None if words or not wants_lyrics else "Made without captions, because this section has no lyrics yet.",
    }
    with _lock:
        if any(j["state"] == "running" for j in _jobs.values()):
            raise RenderRefused("Videos are already being made. Wait for them to finish.")
        _jobs[project["id"]] = job
        _cancel.clear()
    threading.Thread(target=_run, args=(project, footage, words, job), daemon=True).start()
    return status(project)


def _run(project: dict, footage: list[dict], words: list[dict], job: dict) -> None:
    style = project["style"]
    trim = (project["trim_start"], project["trim_end"])
    # A new base each time, so generating again gives fresh edits.
    base_seed = random.randrange(1_000_000)
    try:
        plan = engine.build_beat_plan(
            project["beats"], *trim, style["cut_density"], project["energy_curve"]
        )
        with tempfile.TemporaryDirectory(prefix="beatcut-") as temp:
            captions = Path(temp) / "captions.ass"
            ending = card = None
            if style["ending"]:
                starts = engine.ending_start(plan, style["ending_seconds"])
                ending = (starts, trim[1] - trim[0], style["ending_text"])
                card = (Path(temp) / "ending.png", starts)
                engine.make_ending_card(config.COVERS_DIR / project["cover"], card[0])
            for number in range(1, job["total"] + 1):
                job.update(current=number, progress=0.0)
                hook, look = look_for(style, number)
                if style["show"] in ("lyrics", "none"):
                    hook = ""
                engine.generate_ass_subtitles(
                    words, hook, look, style["accent"], captions,
                    hook_size=style["hook_size"], hook_position=style["hook_position"],
                    safe_zone=style["safe_zone"], text_hex=style["text_color"],
                    ending=ending,
                )
                engine.render_variant(
                    config.AUDIO_DIR / project["audio_file"], *trim,
                    [clips.clip_path(c) for c in footage], plan, captions,
                    {
                        "seed": base_seed + number,
                        "beat_zoom": style["beat_zoom"],
                        "downbeats": project["downbeats"],
                        "dark_overlay": style["dark_overlay"],
                        "bars": style["bars"],
                        "grain": style["grain"],
                        "vignette": style["vignette"],
                        "ending": card,
                    },
                    video_file(project["id"], number),
                    on_progress=lambda share: job.update(progress=round(share, 3)),
                    cancelled=_cancel.is_set,
                )
        # Drop leftovers from an earlier, larger batch.
        for number, path in finished(project["id"]).items():
            if number > job["total"]:
                remove(path)
        job["state"] = "done"
    except engine.Cancelled:
        made = job["current"] - 1
        job.update(state="cancelled", note=f"Stopped after {made} new video{'' if made == 1 else 's'}.")
    except engine.RenderError as error:
        job.update(state="error", error=str(error))
    except Exception:
        logging.exception("Render failed")
        job.update(state="error", error="Something went wrong while making the video.")


def status(project: dict) -> dict:
    job = _jobs.get(project["id"]) or {
        "state": "idle", "current": 0, "total": 0, "progress": 0.0, "error": None, "note": None,
    }
    videos = []
    for number, path in finished(project["id"]).items():
        info = path.stat()
        made = datetime.fromtimestamp(info.st_mtime, timezone.utc)
        # The time in the URLs stops the browser showing an older cached version.
        stamp = int(info.st_mtime)
        videos.append({
            "number": number,
            "url": f"/renders/{path.name}?t={stamp}",
            "thumb": f"/api/render/{project['id']}/{number}/thumb?t={stamp}",
            "size": info.st_size,
            "made_at": made.isoformat(),
        })
    return {**job, "videos": videos}
