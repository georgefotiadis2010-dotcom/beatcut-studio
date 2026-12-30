"""Background generation of a project's video variants, one batch at a time."""

import json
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
DRAFT_BYTES_PER_SEC = 300_000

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
    path.with_suffix(".json").unlink(missing_ok=True)


def recipe_for(project_id: str, number: int) -> dict | None:
    """Everything needed to make a version again, or None for videos from older batches."""
    path = video_file(project_id, number).with_suffix(".json")
    return json.loads(path.read_text()) if path.is_file() else None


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


def is_running(project_id: str) -> bool:
    return _jobs.get(project_id, {}).get("state") == "running"


def cancel(project_id: str) -> None:
    if is_running(project_id):
        _cancel.set()


def _check_space(project_id: str, numbers: list[int], length: float, draft: bool) -> None:
    count = len(numbers)
    replaced = sum(p.stat().st_size for n, p in finished(project_id).items() if n in numbers)
    rate = DRAFT_BYTES_PER_SEC if draft else MAX_BYTES_PER_SEC
    needed = max(0, count * length * rate - replaced) + MIN_FREE_BYTES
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
            entry = {"word": word["word"], "start": start, "end": end}
            if word.get("break_before"):
                entry["break_before"] = True
            words.append(entry)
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


def start(project: dict, draft: bool = False) -> dict:
    """Make a new batch, replacing the project's earlier videos."""
    if project["trim_start"] is None or project["trim_end"] is None:
        raise RenderRefused("Choose a section of the song first.")
    excluded = set(project.get("excluded_clips", []))
    footage = [c for c in clips.list_clips() if c["id"] not in excluded]
    if not footage:
        raise RenderRefused("Add or select at least one clip first.")

    style = project["style"]
    trim = (project["trim_start"], project["trim_end"])
    wants_lyrics = style["show"] in ("both", "lyrics")
    words = _caption_words(project) if wants_lyrics else []
    plan = engine.build_beat_plan(
        project["beats"], *trim, style["cut_density"], project["energy_curve"]
    )
    lengths = [n / engine.FPS for n in engine.to_frames(plan)]
    tasks = {}
    saved = project.get("variations") or []
    known = {c["id"] for c in footage}
    def _custom(item: dict) -> bool:
        shots = item.get("shots") or []
        if not shots or not all(shot.get("clip") in known and (shot.get("duration") or 0) > 0.19 for shot in shots):
            return False
        return abs(sum(float(shot["duration"]) for shot in shots) - (trim[1] - trim[0])) < 0.08

    use_saved = bool(saved) and all(
        item.get("shots") and all(shot["clip"] in known for shot in item["shots"])
        and (len(item.get("shots", [])) == len(plan) or _custom(item))
        for item in saved
    )
    count = len(saved) if use_saved else style["variant_count"]
    for number in range(1, count + 1):
        if use_saved:
            item = saved[number - 1]
            hook, look, shots = item["hook"], item["look"], item["shots"]
        else:
            hook, look = look_for(style, number)
            slices = engine.pick_slices([c["duration"] for c in footage], lengths, random.Random())
            shots = [{"clip": footage[i]["id"], "start": round(at, 3), "duration": round(lengths[n], 3), "speed": 1} for n, (i, at) in enumerate(slices)]
        shot_plan = [float(shot.get("duration") or plan[i]) for i, shot in enumerate(shots)] if shots and all(shot.get("duration") for shot in shots) else plan
        tasks[number] = {
            "draft": draft,
            "trim": trim,
            "plan": shot_plan,
            "words": words,
            "hook": hook if style["show"] in ("both", "hook") else "",
            "look": look,
            "style": style,
            "downbeats": project["downbeats"],
            "shots": shots,
        }
    note = None if words or not wants_lyrics else "Made without captions, because this section has no lyrics yet."
    return _launch(project, tasks, note, replace_all=True)


def export(project: dict, numbers: list[int] | None) -> dict:
    """Make full-quality versions of previews, keeping every shot the same."""
    recipes = {n: recipe_for(project["id"], n) for n in numbers or finished(project["id"])}
    tasks = {n: {**r, "draft": False} for n, r in recipes.items() if r and r["draft"]}
    if not tasks:
        raise RenderRefused("There are no previews to export.")
    return _launch(project, tasks)


def swap(project: dict, number: int, shot: int, clip_id: str) -> dict:
    """Use another clip for one shot and remake only that version.

    Choosing the clip it already has picks a different moment from it.
    """
    recipe = recipe_for(project["id"], number)
    clip = store.get_clip(clip_id)
    if recipe is None:
        raise RenderRefused("This video was made before clips could be swapped. Generate it again first.")
    if clip is None or not 0 <= shot < len(recipe["shots"]):
        raise RenderRefused("That clip or shot no longer exists.")
    previous = recipe["shots"][shot]
    speed = float(previous.get("speed") or 1)
    room = max(0.0, clip["duration"] - recipe["plan"][shot] * speed - 0.1)
    recipe["shots"][shot] = {**previous, "clip": clip_id, "start": round(random.uniform(0, room), 3)}
    return _launch(project, {number: recipe})


def _launch(project: dict, tasks: dict[int, dict], note: str | None = None, replace_all: bool = False) -> dict:
    first = next(iter(tasks.values()))
    if any(r["style"]["ending"] for r in tasks.values()) and not project.get("cover"):
        raise RenderRefused("Add your cover art under Ending in the Style tab, or turn the ending off.")
    known = {c["id"] for c in clips.list_clips()}
    for number, recipe in tasks.items():
        if any(s["clip"] not in known for s in recipe["shots"]):
            raise RenderRefused(f"Version {number} uses a clip you've deleted. Swap that shot, or generate again.")
    _check_space(project["id"], list(tasks), sum(first["plan"]), first["draft"])
    job = {
        "state": "running", "current": 1, "total": len(tasks), "progress": 0.0,
        "error": None, "note": note,
    }
    with _lock:
        if any(j["state"] == "running" for j in _jobs.values()):
            raise RenderRefused("Videos are already being made. Wait for them to finish.")
        _jobs[project["id"]] = job
        _cancel.clear()
    threading.Thread(target=_run, args=(project, tasks, job, replace_all), daemon=True).start()
    return status(project)


def _run(project: dict, tasks: dict[int, dict], job: dict, replace_all: bool) -> None:
    try:
        for turn, (number, recipe) in enumerate(tasks.items(), 1):
            job.update(current=turn, progress=0.0)
            out = video_file(project["id"], number)
            _render(project, recipe, out, job)
            out.with_suffix(".json").write_text(json.dumps(recipe))
        if replace_all:  # drop leftovers from an earlier, larger batch
            for number, path in finished(project["id"]).items():
                if number not in tasks:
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


def _render(project: dict, recipe: dict, out: Path, job: dict) -> None:
    style, plan, trim = recipe["style"], recipe["plan"], recipe["trim"]
    used = list(dict.fromkeys(s["clip"] for s in recipe["shots"]))
    with tempfile.TemporaryDirectory(prefix="beatcut-") as temp:
        captions = Path(temp) / "captions.ass"
        ending = card = None
        if style["ending"]:
            starts = engine.ending_start(plan, style["ending_seconds"])
            ending = (starts, trim[1] - trim[0], style["ending_text"])
            card = (Path(temp) / "ending.png", starts)
            engine.make_ending_card(config.COVERS_DIR / project["cover"], card[0])
        engine.generate_ass_subtitles(
            recipe["words"], recipe["hook"], recipe["look"], style["accent"], captions,
            hook_size=style["hook_size"], hook_position=style["hook_position"],
            safe_zone=style["safe_zone"], text_hex=style["text_color"], ending=ending,
        )
        engine.render_variant(
            config.AUDIO_DIR / project["audio_file"], *trim,
            [clips.clip_path(store.get_clip(c)) for c in used], plan, captions,
            {
                "draft": recipe["draft"],
                "slices": [
                    {
                        "clip": used.index(s["clip"]),
                        "start": s["start"],
                        "speed": s.get("speed") or 1,
                        "reverse": bool(s.get("reverse")),
                        "freeze": bool(s.get("freeze")),
                        "filter": s.get("filter") or style.get("video_filter"),
                    }
                    for s in recipe["shots"]
                ],
                "video_filter": style.get("video_filter"),
                "downbeats": recipe["downbeats"],
                "ending": card,
                **{key: style[key] for key in ("beat_zoom", "dark_overlay", "bars", "grain", "vignette")},
            },
            out,
            on_progress=lambda share: job.update(progress=round(share, 3)),
            cancelled=_cancel.is_set,
        )


def status(project: dict) -> dict:
    job = _jobs.get(project["id"]) or {
        "state": "idle", "current": 0, "total": 0, "progress": 0.0, "error": None, "note": None,
    }
    videos = []
    for number, path in finished(project["id"]).items():
        info = path.stat()
        made = datetime.fromtimestamp(info.st_mtime, timezone.utc)
        # The time in the URLs stops the browser showing an older cached version.
        stamp = int(info.st_mtime * 1000)
        recipe = recipe_for(project["id"], number)
        videos.append({
            "number": number,
            "draft": bool(recipe and recipe["draft"]),
            "swappable": recipe is not None,
            "url": f"/renders/{path.name}?t={stamp}",
            "thumb": f"/api/render/{project['id']}/{number}/thumb?t={stamp}",
            "size": info.st_size,
            "made_at": made.isoformat(),
        })
    return {**job, "videos": videos}
