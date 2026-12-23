"""Beat, energy and section analysis for uploaded songs."""

import subprocess
from pathlib import Path

import librosa
import numpy as np

SAMPLE_RATE = 22050
HOP = 256  # about 12 ms per analysis frame
# Onset peaks land about two frames after the actual hit (measured on test songs).
ONSET_DELAY = 2 * HOP / SAMPLE_RATE
SLOW_BPM = 90  # tempos below this are checked for a half-speed reading
BEATS_PER_BAR = 4
BARS_PER_BLOCK = 4  # sections are labelled in blocks of this many bars
SUGGESTED_SEC = 30.0


class AudioError(ValueError):
    """The file can't be decoded or analyzed."""


def decode(path: Path) -> np.ndarray:
    """Decode any format FFmpeg can read to mono float samples."""
    result = subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-i", str(path), "-map", "0:a:0",
         "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "-"],
        capture_output=True,
    )
    samples = np.frombuffer(result.stdout, dtype=np.float32)
    if result.returncode != 0 or samples.size == 0:
        raise AudioError("This file couldn't be read as audio.")
    return samples


def strength_at(onsets: np.ndarray, times: np.ndarray) -> np.ndarray:
    """Peak onset strength near each time; hits rarely land on the exact frame."""
    frames = librosa.time_to_frames(times, sr=SAMPLE_RATE, hop_length=HOP)
    return np.array([onsets[max(0, f - 3):f + 4].max(initial=0) for f in frames])


def track_beats(onsets: np.ndarray, low_onsets: np.ndarray) -> tuple[np.ndarray, float]:
    def track(**options) -> tuple[np.ndarray, float]:
        tempo, beats = librosa.beat.beat_track(
            onset_envelope=onsets, sr=SAMPLE_RATE, hop_length=HOP,
            trim=False, units="time", **options,
        )
        return np.asarray(beats, dtype=float), float(np.atleast_1d(tempo)[0])

    beats, tempo = track()
    bpm = measure_bpm(beats, tempo)
    if bpm < SLOW_BPM and len(beats) > 1:
        # Strong hits halfway between beats mean the tempo was read at half speed.
        # Bass is checked separately: a kick between snares is weak in the full mix.
        middles = (beats[1:] + beats[:-1]) / 2
        if any(
            np.median(strength_at(band, middles)) > 0.5 * np.median(strength_at(band, beats))
            for band in (onsets, low_onsets)
        ):
            beats, tempo = track(bpm=bpm * 2)
            bpm = measure_bpm(beats, tempo)
    return beats, bpm


def measure_bpm(beats: np.ndarray, fallback: float) -> float:
    """Tempo from beat spacing, averaged over spans to cancel frame rounding."""
    if len(beats) < 2:
        return fallback
    span = min(16, len(beats) - 1)
    return float(60 * span / np.median(beats[span:] - beats[:-span]))


def find_downbeats(beats: np.ndarray, low_onsets: np.ndarray) -> np.ndarray:
    """Every 4th beat, starting from the phase with the strongest bass hits."""
    if len(beats) < BEATS_PER_BAR:
        return beats[:1]
    strength = strength_at(low_onsets, beats)
    phase = max(range(BEATS_PER_BAR), key=lambda p: strength[p::BEATS_PER_BAR].mean())
    return beats[phase::BEATS_PER_BAR]


def rms_between(power_sum: np.ndarray, start: float, end: float) -> float:
    """RMS of a time range, from the running sum of squared samples."""
    a = int(round(start * SAMPLE_RATE))
    b = min(int(round(end * SAMPLE_RATE)), len(power_sum) - 1)
    return float(np.sqrt(max(power_sum[b] - power_sum[a], 0) / (b - a))) if b > a else 0.0


def suggest_window(
    power_sum: np.ndarray, downbeats: np.ndarray, duration: float
) -> tuple[float, float]:
    """Loudest 30 seconds that starts on a downbeat."""
    if duration <= SUGGESTED_SEC:
        return 0.0, duration
    latest = duration - SUGGESTED_SEC
    starts = [float(t) for t in downbeats if t <= latest] or [0.0]
    best = max(starts, key=lambda t: rms_between(power_sum, t, t + SUGGESTED_SEC))
    return best, best + SUGGESTED_SEC


def label_sections(
    power_sum: np.ndarray, downbeats: np.ndarray, duration: float
) -> list[dict]:
    """Rough Intro / Verse / Chorus labels from the loudness of 4-bar blocks."""
    inner = [float(t) for t in downbeats[::BARS_PER_BLOCK] if 1 < t < duration - 1]
    edges = [0.0, *inner, duration]
    blocks = list(zip(edges, edges[1:]))
    levels = np.array([rms_between(power_sum, a, b) for a, b in blocks])
    low, high = np.percentile(levels, [10, 90])
    # With little contrast there's no evidence for a chorus, so call it all verse.
    has_contrast = high > low * 1.25
    threshold = low + 0.6 * (high - low)

    sections: list[dict] = []
    for (start, end), level in zip(blocks, levels):
        label = "Chorus/Drop" if has_contrast and level >= threshold else "Verse"
        if sections and sections[-1]["label"] == label:
            sections[-1]["end"] = end
        else:
            sections.append({"label": label, "start": start, "end": end})
    if len(sections) > 1 and sections[0]["label"] == "Verse":
        first = sections[0]
        intro_end = next((t for t in edges[1:] if t >= 8), first["end"])
        if first["end"] - intro_end > 8:
            # A long quiet opening is an intro followed by a verse.
            sections.insert(1, {"label": "Verse", "start": intro_end, "end": first["end"]})
            first["end"] = intro_end
        first["label"] = "Intro"
    return [
        {"label": s["label"], "start": round(s["start"], 3), "end": round(s["end"], 3)}
        for s in sections
    ]


def analyze(path: Path) -> dict:
    y = decode(path)
    duration = len(y) / SAMPLE_RATE
    if duration < 2:
        raise AudioError("This audio is too short to analyze.")
    if float(np.abs(y).max()) < 1e-4:
        raise AudioError("This audio is silent.")

    onsets = librosa.onset.onset_strength(y=y, sr=SAMPLE_RATE, hop_length=HOP)
    low_onsets = librosa.onset.onset_strength(
        y=y, sr=SAMPLE_RATE, hop_length=HOP, fmax=200, n_mels=8
    )
    beats, bpm = track_beats(onsets, low_onsets)
    downbeats = find_downbeats(beats, low_onsets)
    beats = np.maximum(beats - ONSET_DELAY, 0)
    downbeats = np.maximum(downbeats - ONSET_DELAY, 0)

    power_sum = np.concatenate([[0.0], np.cumsum(y.astype(np.float64) ** 2)])
    energy = np.array(
        [rms_between(power_sum, t, t + 1) for t in range(int(np.ceil(duration)))]
    )
    start, end = suggest_window(power_sum, downbeats, duration)

    return {
        "duration_sec": round(duration, 3),
        "bpm": round(bpm, 1),
        "beats": np.round(beats, 3).tolist(),
        "downbeats": np.round(downbeats, 3).tolist(),
        "energy_curve": np.round(energy / energy.max(), 4).tolist(),
        "sections": label_sections(power_sum, downbeats, duration),
        "suggested_start": round(start, 3),
        "suggested_end": round(end, 3),
    }


def scale_tempo(detected: dict, factor: float) -> dict:
    """Beat grid at half, normal or double the detected tempo."""
    beats, downbeats = detected["beats"], detected["downbeats"]
    if factor != 1 and len(beats) > 1 and downbeats:
        phase = beats.index(downbeats[0]) % 2
        if factor == 2:
            downbeats = beats[phase::2]
            middles = [round((a + b) / 2, 3) for a, b in zip(beats, beats[1:])]
            beats = sorted(beats + middles)
        else:
            beats, downbeats = beats[phase::2], downbeats[::2]
    return {
        "bpm": round(detected["bpm"] * factor, 1),
        "beats": beats,
        "downbeats": downbeats,
        "tempo_factor": factor,
    }
