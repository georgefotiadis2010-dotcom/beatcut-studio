"""Render a synthetic song and solid-color clips, then check the result frame by frame.

Run: ~/.beatcut/venv/bin/python backend/test_engine.py [output.mp4]
"""

import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

import config
import engine

BPM = 128
TRIM = (10.0, 25.0)
COLORS = ["red", "green", "blue", "yellow", "magenta", "cyan"]


def ffmpeg(*args) -> bytes:
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-y", *map(str, args)], check=True, capture_output=True
    ).stdout


def cut_frames(video: Path) -> list[int]:
    """Frames where the picture changes, judged from a strip clear of any text."""
    raw = ffmpeg("-i", video, "-vf", "crop=1080:100:0:1800,scale=1:1", "-pix_fmt", "rgb24",
                 "-f", "rawvideo", "-")
    pixels = np.frombuffer(raw, np.uint8).reshape(-1, 3).astype(int)
    return (np.where(np.abs(np.diff(pixels, axis=0)).sum(1) > 60)[0] + 1).tolist()


def check_font(style: dict, ass: Path) -> None:
    """A missing font silently falls back to another, so make sure ours was used."""
    log = subprocess.run(
        ["ffmpeg", "-v", "verbose", "-nostdin", "-f", "lavfi", "-i", "color=s=108x192:d=1",
         "-vf", f"ass={ass}", "-f", "null", "-"], capture_output=True, text=True).stderr
    picked = [line.split(", ")[-1] for line in log.splitlines()
              if "fontselect:" in line and f"({style['assFont']}," in line]
    letters = lambda name: name.replace("-", "").replace(" ", "").lower()
    assert picked and all(letters(p) == letters(style["assFont"]) for p in picked), (style, picked)


def main() -> None:
    config.prefer_full_ffmpeg()
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        out = Path(sys.argv[1]) if len(sys.argv) > 1 else work / "out.mp4"
        song = work / "song.wav"
        ffmpeg("-f", "lavfi", "-i", "sine=frequency=220:duration=40", song)
        paths = []
        for i, color in enumerate(COLORS):
            paths.append(work / f"{color}.mp4")
            size = "1920x1080" if i % 2 else "720x1280"
            ffmpeg("-f", "lavfi", "-i", f"color={color}:s={size}:r={[24, 30, 60][i % 3]}:d=8",
                   "-pix_fmt", "yuv420p",
                   # Cameras tag their colors and some apps don't; mixing them once lost frames.
                   *(["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"] if i % 2 else []),
                   paths[-1])

        beats = (np.arange(85) * 60 / BPM).round(3).tolist()
        energy = [0.3] * 18 + [1.0] * 22
        words = [
            {"word": w, "start": 0.5 + i * 0.4, "end": 0.85 + i * 0.4}
            for i, w in enumerate("Every beat lands right where it should tonight.".split())
        ]

        for density in ("0.5", "1", "2", "4", "dynamic"):
            plan = engine.build_beat_plan(beats, *TRIM, density, energy)
            assert abs(sum(plan) - (TRIM[1] - TRIM[0])) < 1e-6
            cuts = TRIM[0] + np.cumsum(plan)[:-1]
            if density == "0.5":
                marks = sorted(beats + [(a + b) / 2 for a, b in zip(beats, beats[1:])])
            else:
                marks = beats
            assert all(min(abs(c - b) for b in marks) < 1e-3 for c in cuts), "cut is off the beat"
            print(f"plan {density:>7}: {len(plan)} segments")

        plan = engine.build_beat_plan(beats, *TRIM, "2", energy)
        for preset in engine.CAPTION_STYLES:
            ass = work / f"{preset}.ass"
            engine.generate_ass_subtitles(words, "Wait for the drop", preset, "#ffd400", ass)
            check_font(engine.CAPTION_STYLES[preset], ass)
            engine.render_variant(
                song, *TRIM, paths, plan, ass,
                {"seed": 1, "beat_zoom": True, "downbeats": beats[::4], "dark_overlay": 15}, out,
            )
            info = json.loads(subprocess.run(
                ["ffprobe", "-v", "error", "-count_frames", "-show_streams", "-of", "json", out],
                check=True, capture_output=True).stdout)["streams"]
            video, audio = info
            assert (video["width"], video["height"]) == (1080, 1920)
            assert (video["codec_name"], video["pix_fmt"]) == ("h264", "yuv420p")
            assert video["r_frame_rate"] == "30/1" and int(video["nb_read_frames"]) == 450
            assert audio["codec_name"] == "aac" and abs(float(audio["duration"]) - 15) < 0.05
            expected = np.cumsum(engine.to_frames(plan))[:-1].tolist()
            assert cut_frames(out) == expected, "a cut landed on the wrong frame"
            print(f"render {preset:>7}: all {len(expected)} cuts on the exact frame")

        # Every look at once, ending on the cover art.
        cover, card = work / "cover.png", work / "card.png"
        ffmpeg("-f", "lavfi", "-i", "color=white:s=600x600", "-frames:v", "1", cover)
        engine.make_ending_card(cover, card)
        starts = engine.ending_start(plan, 3)
        assert any(abs(TRIM[0] + starts - b) < 1e-6 for b in beats), "the ending is off the beat"
        engine.generate_ass_subtitles(words, "", "bold", "#ffd400", ass, ending=(starts, 15, "Out now"))
        engine.render_variant(song, *TRIM, paths, plan, ass, {
            "seed": 1, "bars": True, "grain": 40, "vignette": True, "ending": (card, starts)}, out)
        raw = ffmpeg("-i", out, "-vf", "crop=100:100:490:800,scale=1:1", "-pix_fmt", "gray",
                     "-f", "rawvideo", "-")
        white = np.where(np.frombuffer(raw, np.uint8) > 225)[0]
        assert len(raw) == 450 and white[0] == round(starts * 30) and white[-1] == 449, white
        print("looks and ending: on the exact frame")
    print("OK")


if __name__ == "__main__":
    main()
