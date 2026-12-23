"""Background generation of a project's video variants, one batch at a time."""

import logging
import math
import random
import shutil
import tempfile
import threading
from datetime import datetime, timezone
from pathlib import Path

import clips
import config
import engine
import store

MIN_FREE_BYTES = 1_000_000_000

_lock = threading.Lock()
_jobs: dict[str, dict] = {}  # latest job per project; lost on restart, which is fine


class RenderRefused(ValueError):
    """The batch can't start; the message says why."""


def video_file(project_id: str, number: int) -> Path:
    return config.RENDERS_DIR / f"{project_id}_v{number}.mp4"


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
    if shutil.disk_usage(config.WORKSPACE_DIR).free < MIN_FREE_BYTES:
        raise RenderRefused("Your Mac is almost out of space. Free up at least 1 GB, then try again.")

    words = _caption_words(project)
    job = {
        "state": "running",
        "current": 1,
        "total": project["style"]["variant_count"],
        "progress": 0.0,
        "error": None,
        "note": None if words else "Made without captions, because this section has no lyrics yet.",
    }
    with _lock:
        if any(j["state"] == "running" for j in _jobs.values()):
            raise RenderRefused("Videos are already being made. Wait for them to finish.")
        _jobs[project["id"]] = job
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
            for number in range(1, job["total"] + 1):
                job.update(current=number, progress=0.0)
                hook, look = look_for(style, number)
                engine.generate_ass_subtitles(
                    words, hook, look, style["accent"], captions,
                    hook_size=style["hook_size"], hook_position=style["hook_position"],
                    safe_zone=style["safe_zone"],
                )
                engine.render_variant(
                    config.AUDIO_DIR / project["audio_file"], *trim,
                    [clips.clip_path(c) for c in footage], plan, captions,
                    {
                        "seed": base_seed + number,
                        "beat_zoom": style["beat_zoom"],
                        "downbeats": project["downbeats"],
                        "dark_overlay": style["dark_overlay"],
                    },
                    video_file(project["id"], number),
                    on_progress=lambda share: job.update(progress=round(share, 3)),
                )
        # Drop leftovers from an earlier, larger batch.
        for number in range(job["total"] + 1, 6):
            video_file(project["id"], number).unlink(missing_ok=True)
        job["state"] = "done"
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
    for number in range(1, 6):
        path = video_file(project["id"], number)
        if path.exists():
            info = path.stat()
            made = datetime.fromtimestamp(info.st_mtime, timezone.utc)
            videos.append({
                "number": number,
                # The time in the URL stops the browser showing an older cached version.
                "url": f"/renders/{path.name}?t={int(info.st_mtime)}",
                "size": info.st_size,
                "made_at": made.isoformat(),
            })
    return {**job, "videos": videos}
