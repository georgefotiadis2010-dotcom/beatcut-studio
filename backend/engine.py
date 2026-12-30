"""Beat-synced video assembly: cut planning, captions and rendering."""

import json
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
BAR_SHARE = 0.11  # height of each film bar; keep in step with StylePreview.tsx
CUTTING_SHARE = 0.4  # roughly how much of a render is spent cutting clips

# Shared with the app's preview. Sizes are in CSS pixels of the 1080-wide video.
# `lineHeight` is the font's own: ASS sizes a font by it, CSS by its em.
# `char` is the average letter width as a share of the size.
# `bottom` is the distance from the bottom of the frame, with and without the safe zone.
CAPTION_STYLES = json.loads(
    (Path(__file__).parent.parent / "frontend/src/captions.json").read_text()
)
HOOK_LINE_HEIGHT = 1.366  # Avenir Next
COVER_SIZE, COVER_TOP = 800, 440
ENDING_TEXT_TOP = COVER_TOP + COVER_SIZE + 60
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
    elif cut_density == "0.5":
        # A cut on every beat and halfway between neighbouring beats.
        halves: list[float] = []
        for beat, nxt in zip(inside, inside[1:]):
            halves.append(beat)
            halves.append((beat + nxt) / 2)
        if inside:
            halves.append(inside[-1])
        inside = halves

        def step_at(beat: float) -> int:
            return 1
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
    """Split words into short single-line captions, breaking at pauses, sentences and manual breaks."""
    max_chars = (WIDTH - 2 * SIDE_MARGIN) / (style["size"] * style["char"])
    groups: list[list[dict]] = []
    for word in words:
        group = groups[-1] if groups else []
        fits = (
            group
            and not word.get("break_before")
            and len(group) < style["maxWords"]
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
    ending: tuple[float, float, str] | None = None,
) -> None:
    """Write a 1080x1920 .ass file with word-timed captions and the opening hook.

    `ending` is when the cover art starts and ends, and the text under it.
    """
    style = CAPTION_STYLES[style_preset]
    accent = _ass_color(accent_hex)
    plain = _ass_color(text_hex)
    red, green, blue = (int(accent_hex[i:i + 2], 16) for i in (1, 3, 5))
    opposite = _ass_color(f"#{255 - red:02x}{255 - green:02x}{255 - blue:02x}")
    # Black or white, whichever reads better on the accent color.
    contrast = "000000" if 0.3 * red + 0.59 * green + 0.11 * blue > 140 else "FFFFFF"
    margin_v = round(HEIGHT * style["bottom"][0 if safe_zone else 1])
    hook_top = round(HEIGHT * HOOK_TOP[hook_position])
    events: list[str] = []

    def add(layer: int, start: float, end: float, name: str, text: str) -> None:
        if round(end * 100) > round(start * 100):
            events.append(
                f"Dialogue: {layer},{_ass_time(start)},{_ass_time(end)},{name},,0,0,0,,{text}"
            )

    if ending:
        starts, ends, text = ending
        # Nothing else is shown over the cover art.
        words = [{**w, "end": min(w["end"], starts)} for w in words if w["start"] < starts - 0.05]
        if text.strip():
            add(1, starts, ends, "Ending", r"{\q0}" + _ass_text(text))

    if hook_text.strip():
        # \q0 lets a long hook wrap; captions are already split to fit one line.
        add(1, 0, HOOK_SEC, "Hook", r"{\q0\fad(0,150)}" + _ass_text(hook_text))

    effect = style["effect"]
    x, y = WIDTH // 2, HEIGHT - margin_v
    groups = _group_words(words, style)
    for g, group in enumerate(groups):
        labels = [_ass_text(re.sub(r"[.,;:]+$", "", w["word"])) or w["word"] for w in group]
        if style["upper"]:
            labels = [label.upper() for label in labels]
        next_start = groups[g + 1][0]["start"] if g + 1 < len(groups) else float("inf")
        group_end = min(group[-1]["end"] + 0.35, next_start, ending[0] if ending else float("inf"))

        # Shrink a single word that's too long for the line.
        width = len(" ".join(labels)) * style["size"] * style["char"]
        shrink = min(1.0, (WIDTH - 2 * SIDE_MARGIN) / width)
        size = rf"\fs{round(style['size'] * style['lineHeight'] * shrink)}"

        # Effects where one line covers the whole group.
        whole = None
        if effect == "fill":
            clock = group[0]["start"]
            parts = []
            for word, label in zip(group, labels):
                wait = round((word["start"] - clock) * 100)
                sung = round((word["end"] - word["start"]) * 100)
                parts.append((rf"{{\k{wait}}}" if wait > 0 else "") + rf"{{\kf{sung}}}{label}")
                clock = word["end"]
            whole = f"{{{size}}}" + " ".join(parts)
        elif effect == "phrase":
            whole = rf"{{{size}\fad(180,120)}}" + " ".join(labels)
        elif effect == "single":
            pop = r"\fscx82\fscy82\t(0,90,\fscx100\fscy100)"
            whole = f"{{{size}{pop}}}" + " ".join(labels)
        elif effect == "type":
            parts = []
            for word, label in zip(group, labels):
                at = (word["start"] - group[0]["start"]) * 1000
                gap = min(60, (word["end"] - word["start"]) * 1000 / len(label))
                letters = [
                    rf"{{\alpha&HFF&\t({round(at + i * gap)},{round(at + i * gap) + 1},\alpha&H00&)}}{letter}"
                    for i, letter in enumerate(label)
                ]
                parts.append("".join(letters))
            whole = f"{{{size}}}" + " ".join(parts)
        if whole is not None:
            add(0, group[0]["start"], group_end, "Caption", whole)
            continue

        for i, word in enumerate(group):
            end = group[i + 1]["start"] if i + 1 < len(group) else group_end
            if effect == "split":
                # Two colored copies jump apart on each word, then settle behind the text.
                line = " ".join(labels[:i + 1] + [rf"{{\alpha&HFF&}}{l}" for l in labels[i + 1:]])
                side = 1 if i % 2 else -1
                for color, way in ((accent, side), (opposite, -side)):
                    move = rf"\move({x + 26 * way},{y},{x + 7 * way},{y},0,110)"
                    add(0, word["start"], end, "Caption", rf"{{{size}\1c{color}{move}}}{line}")
                add(1, word["start"], end, "Caption", rf"{{{size}\pos({x},{y})}}{line}")
                continue
            parts = []
            for j, label in enumerate(labels):
                current, unsung = j == i, j > i
                tag = rf"\1c{accent if current else plain}\fscx100\fscy100"
                if effect == "pop" and current:
                    tag = (
                        rf"\1c{accent}\t(0,60,\fscx110\fscy110)"
                        r"\t(60,160,\fscx100\fscy100)"
                    )
                elif effect in ("reveal", "tilt"):
                    tag += r"\alpha&HFF&" if unsung else r"\alpha&H00&"
                elif effect == "glow":
                    tag = rf"\1c{plain}\3c{accent}\blur9" + (r"\1a&H00&\3a&H00&" if current else r"\1a&H50&\3a&HB0&")
                elif effect == "box":
                    tag = r"\alpha&HFF&" if unsung else r"\alpha&H00&"
                elif effect == "stroke":
                    tag = rf"\3c{accent if current else plain}\1c{accent}" + (r"\1a&H00&" if current else r"\1a&HFF&")
                parts.append(f"{{{tag}}}{label}")
            lead = size + (rf"\pos({x},{y})\frz3" if effect == "tilt" else "")
            add(0, word["start"], end, "Caption", f"{{{lead}}}" + " ".join(parts))

    def style_line(name: str, font: str, size: float, primary: str, box: str | None,
                   outline: float, shadow: float, align: int, margin: int) -> str:
        edge = "&H00" + (box or "000000")
        return (
            f"Style: {name},{font},{round(size)},{primary},&H00{plain[2:-1]},"
            f"{edge},{back},0,0,0,0,100,100,0,0,{3 if box else 1},{outline},{shadow},"
            f"{align},{SIDE_MARGIN},{SIDE_MARGIN},{margin},1"
        )

    bare = accent[2:-1]
    primary = "&H00" + {"fill": bare, "box": contrast}.get(effect, plain[2:-1])
    back = f"&H00{bare}" if effect == "single" else "&H80000000"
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
        style_line("Caption", style["assFont"], style["size"] * style["lineHeight"], primary,
                   bare if effect == "box" else None, style["outline"], style["shadow"], 2, margin_v),
        style_line("Hook", "Avenir Next Bold", hook_size * HOOK_LINE_HEIGHT, "&H00000000",
                   "FFFFFF", 14, 0, 8, hook_top),
        style_line("Ending", "Avenir Next Bold", 76 * HOOK_LINE_HEIGHT, "&H00FFFFFF",
                   None, 0, 0, 8, ENDING_TEXT_TOP),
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


def _look_filter(name: str | None) -> str | None:
    """Approximate the studio looks so a per-clip grade survives the Mac export."""
    return {
        "teal": "hue=h=-12:s=1.3,eq=contrast=1.15",
        "golden": "eq=saturation=1.2:brightness=0.04,colorbalance=rs=0.12:gs=0.04:bs=-0.08",
        "midnight": "hue=h=8:s=0.6,eq=brightness=-0.12",
        "matte": "eq=contrast=0.82:saturation=0.8:brightness=0.06",
        "digicam": "eq=saturation=1.25:contrast=1.12:brightness=0.08",
        "vhs": "eq=saturation=1.2:contrast=0.88,boxblur=1:1",
        "dots": "hue=s=0,eq=contrast=1.45",
        "godrays": "eq=brightness=0.1:contrast=0.92",
        "monitor": "eq=saturation=0.85:contrast=1.15",
        "bw": "hue=s=0,eq=contrast=1.22",
        "flash": "hue=s=0,eq=contrast=1.55:brightness=-0.06:gamma=0.88,unsharp=5:5:0.8:3:3:0,colorbalance=bs=0.04:rs=-0.01",
        "film": "eq=contrast=1.06:saturation=0.94",
        "phosphor": "hue=s=0,eq=contrast=1.38:brightness=-0.08",
    }.get(name or "")


def _zoom_filter(
    downbeats: list[float], trim_start: float, trim_end: float, size: tuple[int, int]
) -> str | None:
    """Punch in to 1.04x on each downbeat, easing back over 9 frames."""
    frames = [round((t - trim_start) * FPS) for t in downbeats if trim_start - 0.01 <= t < trim_end]
    if not frames:
        return None
    pulses = "+".join(f"between(on,{max(f, 0)},{f + 9})*(1-(on-{f})/9)" for f in frames)
    return (
        f"zoompan=z='1+0.04*({pulses})':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2'"
        f":d=1:s={size[0]}x{size[1]}:fps={FPS}"
    )


def ending_start(beat_plan: list[float], seconds: float) -> float:
    """When the cover art comes in: the cut closest to `seconds` before the end."""
    cuts = np.cumsum(beat_plan)
    target = cuts[-1] - seconds
    options = [c for c in cuts[:-1] if cuts[-1] - c >= 1]
    return float(min(options, key=lambda c: abs(c - target), default=max(0, target)))


def make_ending_card(cover: Path, out_png: Path) -> None:
    """A full-frame card: the cover art over a dark, blurred copy of itself."""
    _run(
        ["-i", Path(cover).resolve(), "-filter_complex",
         f"[0]split[a][b];[a]scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=increase,"
         f"crop={WIDTH}:{HEIGHT},gblur=sigma=60,drawbox=color=black@0.45:t=fill[back];"
         f"[b]scale={COVER_SIZE}:{COVER_SIZE}:force_original_aspect_ratio=decrease:flags=lanczos[art];"
         f"[back][art]overlay=(W-w)/2:{COVER_TOP}+({COVER_SIZE}-h)/2",
         "-frames:v", "1", Path(out_png).resolve()],
        Path(out_png).resolve().parent,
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
    for the zoom), `dark_overlay` (percent), `bars`, `grain` (percent),
    `vignette`, and `ending` (card image and when it starts). `slices` gives the
    clip and start for each segment instead of picking them from the seed, and
    `draft` makes a small, quick version.
    """
    if not clip_paths:
        raise RenderError("Add some footage first.")
    draft = options.get("draft", False)
    width, height = (WIDTH // 2, HEIGHT // 2) if draft else (WIDTH, HEIGHT)
    frames = to_frames(beat_plan)
    lengths = [n / FPS for n in frames]
    sources = [(Path(path), clips.probe(Path(path))) for path in clip_paths]
    slices = options.get("slices") or pick_slices(
        [info["duration"] for _, info in sources], lengths, random.Random(options.get("seed"))
    )

    with tempfile.TemporaryDirectory(prefix="beatcut-") as temp:
        work = Path(temp)

        def cut(index: int) -> None:
            spec = slices[index]
            if isinstance(spec, dict):
                clip, start = spec["clip"], float(spec["start"])
                speed = max(0.1, min(8.0, float(spec.get("speed") or 1)))
                reverse = bool(spec.get("reverse"))
                freeze = bool(spec.get("freeze"))
                look = spec.get("filter") or options.get("video_filter")
            else:
                clip, start = spec
                speed, reverse, freeze, look = 1.0, False, False, options.get("video_filter")
            path, info = sources[clip]
            needed = 0.04 if freeze else lengths[index] * speed
            filters = []
            if reverse and not freeze:
                filters.append("reverse")
            if speed != 1 and not freeze:
                filters.append(f"setpts=PTS/{speed:.4f}")
            filters += [
                f"fps={FPS}",
                f"scale={width}:{height}:force_original_aspect_ratio=increase:flags=lanczos:out_range=tv",
                f"crop={width}:{height}",
                "setsar=1",
            ]
            if info["hdr"]:
                # HDR phone video is always BT.2020, but not every file is tagged fully.
                filters.append(
                    "setparams=color_primaries=bt2020:colorspace=bt2020nc:range=tv,"
                    "zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,"
                    "tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv"
                )
            if grade := _look_filter(look):
                filters.append(grade)
            # The same tags on every piece: FFmpeg restarts its filters, losing frames, if they change.
            filters.append("format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv")
            if freeze:
                filters += [f"loop=loop=-1:size=1:start=0", f"trim=end_frame={frames[index]}", f"setpts=N/{FPS}/TB"]
            # Looping covers clips shorter than the segment.
            loop = [] if freeze else (["-stream_loop", "-1"] if info["duration"] < needed + 0.1 else [])
            window = ["-t", f"{needed:.3f}"] if reverse and not freeze else []
            _run(
                [*loop, "-ss", f"{start:.3f}", *window, "-i", path.resolve(), "-map", "0:v:0", "-an",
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
            filters.append(_zoom_filter(options.get("downbeats", []), trim_start, trim_end, (width, height)))
        if options.get("dark_overlay"):
            filters.append(f"drawbox=color=black@{options['dark_overlay'] / 100}:t=fill")
        if options.get("vignette"):
            filters.append("vignette=angle=PI/4.5")
        if options.get("grain"):
            filters.append(f"noise=c0s={round(options['grain'] * 0.3)}:c0f=t+u")
        if options.get("bars"):
            bar = round(height * BAR_SHARE)
            filters += [f"drawbox=y={y}:h={bar}:color=black:t=fill" for y in (0, height - bar)]
        look = ",".join(["[0:v]null", *(f for f in filters if f)])
        card = []
        if options.get("ending"):
            image, starts = options["ending"]
            card = ["-loop", "1", "-framerate", FPS, "-i", Path(image).resolve()]
            look += f"[film];[2:v]scale={width}:{height}[card];[film][card]overlay=enable='gte(n,{round(starts * FPS)})'"
        filters = [
            look,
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
                 "-ss", f"{trim_start:.3f}", "-i", Path(audio_path).resolve(), *card,
                 "-map", "[out]", "-map", "1:a:0",
                 # Phone clips and songs can carry GPS and personal tags.
                 "-map_metadata", "-1", "-map_chapters", "-1",
                 "-filter_complex", ",".join(filters) + "[out]",
                 "-frames:v", sum(frames), "-t", f"{sum(lengths):.3f}",
                 "-c:v", "libx264", *(
                     ["-preset", "veryfast", "-crf", "27"] if draft else
                     ["-preset", "medium", "-crf", "19", "-maxrate", "16M", "-bufsize", "32M"]
                 ), "-profile:v", "high",
                 "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
                 "-movflags", "+faststart", partial],
                work,
                lambda n: on_progress(CUTTING_SHARE + (1 - CUTTING_SHARE) * min(1, n / sum(frames))),
                cancelled,
            )
            partial.replace(out_mp4)
        finally:
            partial.unlink(missing_ok=True)
