"""Beat-synced video assembly: cut planning, captions and rendering."""

import random
import re
import shutil
import subprocess
import tempfile
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import numpy as np

import clips

WIDTH, HEIGHT, FPS = 1080, 1920, 30
SIDE_MARGIN = 120  # clears the TikTok and Reels button column
HOOK_SEC = 3.0
MIN_CUT_SEC = 0.2
CUTTING_SHARE = 0.4  # roughly how much of a render is spent cutting clips

# ASS sizes a font by its full line height, CSS by its em. This is Avenir Next's ratio.
ASS_FONT_SCALE = 1.366

# `size` is in CSS pixels; keep in step with StylePreview.tsx.
# `char` is the average letter width as a share of the size.
# `bottom` is the distance from the bottom of the frame, with and without the safe zone.
CAPTION_STYLES = {
    "bold": {
        "font": "Avenir Next Condensed Heavy", "size": 118, "char": 0.62,
        "max_words": 3, "outline": 7, "shadow": 4, "bottom": (0.32, 0.16),
    },
    "minimal": {
        "font": "Avenir Next Demi Bold", "size": 72, "char": 0.56,
        "max_words": 4, "outline": 2, "shadow": 2, "bottom": (0.32, 0.16),
    },
    "karaoke": {
        "font": "Avenir Next Bold", "size": 64, "char": 0.58,
        "max_words": 5, "outline": 4, "shadow": 2, "bottom": (0.25, 0.08),
    },
}
HOOK_TOP = {"top": 0.13, "upper-mid": 0.27, "center": 0.43}


class RenderError(RuntimeError):
    """FFmpeg couldn't produce the video."""


class Cancelled(Exception):
    """The user stopped the render."""


# --- Cut planning -----------------------------------------------------------


def build_beat_plan(
    beats: list[float],
    trim_start: float,
    trim_end: float,
    cut_density: str,
    energy_curve: list[float],
) -> list[float]:
    """Segment durations that cut on beats and add up to the trim length."""
    inside = [b for b in beats if trim_start - 0.01 <= b < trim_end - MIN_CUT_SEC]
    if cut_density == "dynamic":
        # Compare with the whole song, so a loud section cuts fast throughout.
        medium, high = np.percentile(energy_curve, [35, 70])

        def step_at(beat: float) -> int:
            energy = energy_curve[min(int(beat), len(energy_curve) - 1)]
            return 1 if energy >= high else 2 if energy >= medium else 4
    else:

        def step_at(beat: float) -> int:
            return int(cut_density)

    cuts = [trim_start]
    index = 0
    while index < len(inside):
        if inside[index] - cuts[-1] >= MIN_CUT_SEC:
            cuts.append(inside[index])
        index += step_at(inside[index])
    cuts.append(trim_end)
    return [b - a for a, b in zip(cuts, cuts[1:])]


def to_frames(durations: list[float]) -> list[int]:
    """Whole frames per segment, rounding each cut (not each length) so no drift builds up."""
    edges = np.round(np.concatenate([[0], np.cumsum(durations)]) * FPS).astype(int)
    return np.diff(edges).tolist()


# --- Captions ---------------------------------------------------------------


def _ass_time(seconds: float) -> str:
    cs = max(0, round(seconds * 100))
    return f"{cs // 360000}:{cs // 6000 % 60:02}:{cs // 100 % 60:02}.{cs % 100:02}"


def _ass_color(hex_color: str) -> str:
    r, g, b = (hex_color.lstrip("#")[i:i + 2] for i in (0, 2, 4))
    return f"&H{b}{g}{r}&".upper()


def _ass_text(text: str) -> str:
    # Braces and backslashes are ASS commands, so swap in safe look-alikes.
    text = text.replace("\\", "/").replace("{", "(").replace("}", ")")
    return re.sub(r"\s*\n\s*", r"\\N", text.strip())


def _group_words(words: list[dict], style: dict) -> list[list[dict]]:
    """Split words into short single-line captions, breaking at pauses and sentences."""
    max_chars = (WIDTH - 2 * SIDE_MARGIN) / (style["size"] * style["char"])
    groups: list[list[dict]] = []
    for word in words:
        group = groups[-1] if groups else []
        fits = (
            group
            and len(group) < style["max_words"]
            and len(" ".join(w["word"] for w in [*group, word])) <= max_chars
            and word["start"] - group[-1]["end"] < 0.6
            and not re.search(r"[.!?]$", group[-1]["word"])
        )
        if fits:
            group.append(word)
        else:
            groups.append([word])
    return groups


def generate_ass_subtitles(
    words: list[dict],
    hook_text: str,
    style_preset: str,
    accent_hex: str,
    out_path: Path,
    *,
    hook_size: int = 84,
    hook_position: str = "top",
    safe_zone: bool = True,
    text_hex: str = "#ffffff",
) -> None:
    """Write a 1080x1920 .ass file with word-timed captions and the opening hook."""
    style = CAPTION_STYLES[style_preset]
    accent = _ass_color(accent_hex)
    plain = _ass_color(text_hex)
    margin_v = round(HEIGHT * style["bottom"][0 if safe_zone else 1])
    hook_top = round(HEIGHT * HOOK_TOP[hook_position])
    events: list[str] = []

    def add(layer: int, start: float, end: float, name: str, text: str) -> None:
        if round(end * 100) > round(start * 100):
            events.append(
                f"Dialogue: {layer},{_ass_time(start)},{_ass_time(end)},{name},,0,0,0,,{text}"
            )

    if hook_text.strip():
        # \q0 lets a long hook wrap; captions are already split to fit one line.
        add(1, 0, HOOK_SEC, "Hook", r"{\q0\fad(0,150)}" + _ass_text(hook_text))

    groups = _group_words(words, style)
    for g, group in enumerate(groups):
        labels = [_ass_text(re.sub(r"[.,;:]+$", "", w["word"])) or w["word"] for w in group]
        if style_preset == "bold":
            labels = [label.upper() for label in labels]
        next_start = groups[g + 1][0]["start"] if g + 1 < len(groups) else float("inf")
        group_end = min(group[-1]["end"] + 0.35, next_start)

        # Shrink a single word that's too long for the line.
        width = len(" ".join(labels)) * style["size"] * style["char"]
        shrink = min(1.0, (WIDTH - 2 * SIDE_MARGIN) / width)
        size = rf"\fs{round(style['size'] * ASS_FONT_SCALE * shrink)}"

        if style_preset == "karaoke":
            clock = group[0]["start"]
            parts = []
            for word, label in zip(group, labels):
                wait = round((word["start"] - clock) * 100)
                sung = round((word["end"] - word["start"]) * 100)
                parts.append((rf"{{\k{wait}}}" if wait > 0 else "") + rf"{{\kf{sung}}}{label}")
                clock = word["end"]
            add(0, group[0]["start"], group_end, "Caption", f"{{{size}}}" + " ".join(parts))
            continue

        for i, word in enumerate(group):
            end = group[i + 1]["start"] if i + 1 < len(group) else group_end
            parts = []
            for j, label in enumerate(labels):
                if j == i and style_preset == "bold":
                    tag = (
                        rf"\1c{accent}\t(0,60,\fscx110\fscy110)"
                        r"\t(60,160,\fscx100\fscy100)"
                    )
                elif j == i:
                    tag = rf"\alpha&H00&\1c{accent}"
                elif j > i and style_preset == "minimal":
                    tag = r"\alpha&HFF&"  # not sung yet: keeps its space but stays hidden
                else:
                    tag = rf"\1c{plain}\fscx100\fscy100"
                parts.append(f"{{{tag}}}{label}")
            add(0, word["start"], end, "Caption", f"{{{size}}}" + " ".join(parts))

    def style_line(name: str, font: str, size: float, primary: str, box: bool,
                   outline: float, shadow: float, align: int, margin: int) -> str:
        edge = "&H00FFFFFF" if box else "&H00000000"
        return (
            f"Style: {name},{font},{round(size * ASS_FONT_SCALE)},{primary},&H00{plain[2:-1]},"
            f"{edge},&H80000000,0,0,0,0,100,100,0,0,{3 if box else 1},{outline},{shadow},"
            f"{align},{SIDE_MARGIN},{SIDE_MARGIN},{margin},1"
        )

    primary = "&H00" + (accent if style_preset == "karaoke" else plain)[2:-1]
    header = [
        "[Script Info]",
        "ScriptType: v4.00+",
        f"PlayResX: {WIDTH}",
        f"PlayResY: {HEIGHT}",
        "WrapStyle: 2",
        "ScaledBorderAndShadow: yes",
        "YCbCr Matrix: TV.709",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, "
        "BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, "
        "BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        style_line("Caption", style["font"], style["size"], primary, False,
                   style["outline"], style["shadow"], 2, margin_v),
        style_line("Hook", "Avenir Next Bold", hook_size, "&H00000000", True, 14, 0, 8, hook_top),
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    Path(out_path).write_text("\n".join([*header, *events]) + "\n", encoding="utf-8")


# --- Rendering --------------------------------------------------------------


def pick_slices(
    durations: list[float], lengths: list[float], rng: random.Random
) -> list[tuple[int, float]]:
    """Choose a clip and start time for each segment.

    Every clip is used once before any repeats, never twice in a row, and
    footage isn't reused until a clip has no unused stretch left.
    """
    used: list[list[tuple[float, float]]] = [[] for _ in durations]
    order: list[int] = []
    slices: list[tuple[int, float]] = []
    for length in lengths:
        if not order:
            order = rng.sample(range(len(durations)), len(durations))
            if slices and len(order) > 1 and order[-1] == slices[-1][0]:
                order.insert(0, order.pop())
        clip = order.pop()
        room = max(0.0, durations[clip] - length - 0.1)

        def overlap(start: float) -> float:
            return sum(max(0.0, min(start + length, b) - max(start, a)) for a, b in used[clip])

        start = min((rng.uniform(0, room) for _ in range(40)), key=overlap)
        used[clip].append((start, start + length))
        slices.append((clip, start))
    return slices


def _run(
    command: list,
    cwd: Path,
    on_frame: Callable[[int], None] | None = None,
    cancelled: Callable[[], bool] = lambda: False,
) -> None:
    if cancelled():
        raise Cancelled
    with tempfile.TemporaryFile("w+") as errors:
        process = subprocess.Popen(
            ["ffmpeg", "-v", "error", "-nostdin", "-y", "-progress", "pipe:1",
             *map(str, command)],
            cwd=cwd, stdout=subprocess.PIPE, stderr=errors, text=True,
        )
        with process:
            for line in process.stdout:
                if cancelled():
                    process.kill()
                    raise Cancelled
                if on_frame and line.startswith("frame="):
                    on_frame(int(line.removeprefix("frame=")))
        if process.returncode != 0:
            errors.seek(0)
            raise RenderError(errors.read().strip()[-600:] or "FFmpeg failed.")


def _zoom_filter(downbeats: list[float], trim_start: float, trim_end: float) -> str | None:
    """Punch in to 1.04x on each downbeat, easing back over 9 frames."""
    frames = [round((t - trim_start) * FPS) for t in downbeats if trim_start - 0.01 <= t < trim_end]
    if not frames:
        return None
    pulses = "+".join(f"between(on,{max(f, 0)},{f + 9})*(1-(on-{f})/9)" for f in frames)
    return (
        f"zoompan=z='1+0.04*({pulses})':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2'"
        f":d=1:s={WIDTH}x{HEIGHT}:fps={FPS}"
    )


def render_variant(
    audio_path: Path,
    trim_start: float,
    trim_end: float,
    clip_paths: list[Path],
    beat_plan: list[float],
    ass_path: Path,
    options: dict,
    out_mp4: Path,
    on_progress: Callable[[float], None] = lambda share: None,
    cancelled: Callable[[], bool] = lambda: False,
) -> None:
    """Render one video, reporting progress from 0 to 1.

    Options: `seed` (which edit to make), `beat_zoom`, `downbeats` (song times
    for the zoom) and `dark_overlay` (percent).
    """
    if not clip_paths:
        raise RenderError("Add some footage first.")
    frames = to_frames(beat_plan)
    lengths = [n / FPS for n in frames]
    sources = [(Path(path), clips.probe(Path(path))) for path in clip_paths]
    slices = pick_slices(
        [info["duration"] for _, info in sources], lengths, random.Random(options.get("seed"))
    )

    with tempfile.TemporaryDirectory(prefix="beatcut-") as temp:
        work = Path(temp)

        def cut(index: int) -> None:
            clip, start = slices[index]
            path, info = sources[clip]
            filters = [
                f"fps={FPS}",
                f"scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=increase:flags=lanczos",
                f"crop={WIDTH}:{HEIGHT}",
                "setsar=1",
            ]
            if info["hdr"]:
                # HDR phone video is always BT.2020, but not every file is tagged fully.
                filters.append(
                    "setparams=color_primaries=bt2020:colorspace=bt2020nc:range=tv,"
                    "zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,"
                    "tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv"
                )
            filters.append("format=yuv420p")
            # Looping covers clips shorter than the segment.
            loop = ["-stream_loop", "-1"] if info["duration"] < lengths[index] + 0.1 else []
            _run(
                [*loop, "-ss", f"{start:.3f}", "-i", path.resolve(), "-map", "0:v:0", "-an",
                 "-vf", ",".join(filters), "-frames:v", frames[index],
                 "-c:v", "libx264", "-preset", "ultrafast", "-crf", "12",
                 "-video_track_timescale", "15360", f"{index:04}.mp4"],
                work,
                cancelled=cancelled,
            )

        with ThreadPoolExecutor(max_workers=3) as pool:
            jobs = [pool.submit(cut, i) for i in range(len(frames))]
            try:
                for done, job in enumerate(as_completed(jobs), 1):
                    job.result()
                    on_progress(CUTTING_SHARE * done / len(jobs))
            except BaseException:
                pool.shutdown(cancel_futures=True)  # don't cut the rest after a failure
                raise

        (work / "list.txt").write_text(
            "".join(f"file '{i:04}.mp4'\n" for i in range(len(frames)))
        )
        # Copied beside the segments, so its path never needs escaping in a filter.
        shutil.copyfile(ass_path, work / "captions.ass")

        filters = []
        if options.get("beat_zoom"):
            filters.append(_zoom_filter(options.get("downbeats", []), trim_start, trim_end))
        if options.get("dark_overlay"):
            filters.append(f"drawbox=color=black@{options['dark_overlay'] / 100}:t=fill")
        filters += [
            "ass=captions.ass",
            "format=yuv420p",
            # Tag the color format so players don't have to guess it.
            "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv",
        ]

        # Render beside the target, then swap, so a failed run never leaves a broken video.
        out_mp4 = Path(out_mp4).resolve()
        partial = out_mp4.with_suffix(".partial.mp4")
        try:
            _run(
                ["-f", "concat", "-i", "list.txt",
                 "-ss", f"{trim_start:.3f}", "-i", Path(audio_path).resolve(),
                 "-map", "0:v:0", "-map", "1:a:0",
                 # Phone clips and songs can carry GPS and personal tags.
                 "-map_metadata", "-1", "-map_chapters", "-1",
                 "-vf", ",".join(f for f in filters if f),
                 "-frames:v", sum(frames), "-t", f"{sum(lengths):.3f}",
                 "-c:v", "libx264", "-preset", "medium", "-crf", "19",
                 "-maxrate", "16M", "-bufsize", "32M", "-profile:v", "high",
                 "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
                 "-movflags", "+faststart", partial],
                work,
                lambda n: on_progress(CUTTING_SHARE + (1 - CUTTING_SHARE) * min(1, n / sum(frames))),
                cancelled,
            )
            partial.replace(out_mp4)
        finally:
            partial.unlink(missing_ok=True)
