"""Local word-level transcription of the trimmed part of a song."""

import subprocess
import threading
from pathlib import Path

import numpy as np

WHISPER_RATE = 16000
MIN_WORD_SEC = 0.05
PAUSE_SEC = 0.2

_lock = threading.Lock()
_models: dict = {}


class TranscriptionError(RuntimeError):
    """The clip couldn't be transcribed."""


def slice_audio(path: Path, start: float, end: float) -> np.ndarray:
    """Decode just the trim window to the mono 16 kHz samples Whisper expects."""
    result = subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-ss", str(start), "-i", str(path),
         "-t", str(end - start), "-map", "0:a:0", "-ac", "1",
         "-ar", str(WHISPER_RATE), "-f", "f32le", "-"],
        capture_output=True,
    )
    samples = np.frombuffer(result.stdout, dtype=np.float32)
    if result.returncode != 0 or samples.size == 0:
        raise TranscriptionError("This section of the song couldn't be read.")
    return samples.copy()  # frombuffer is read-only, which torch warns about


def emphasize_vocals(audio: np.ndarray) -> np.ndarray:
    """Pull the sung line forward and push drums and bass back.

    Whisper is a speech model. On a full mix it hears the beat as much as the
    vocal, so a harmonic stem plus a light blend of the original keeps consonants
    while dropping most of the kick and 808.
    """
    try:
        import librosa

        harmonic, _percussive = librosa.effects.hpss(audio, margin=2.0)
        mixed = (0.84 * harmonic + 0.16 * audio).astype(np.float32)
        # Cut rumble under the vocal so kick and 808s stop masking consonants.
        from scipy.signal import lfilter

        rc = 1 / (2 * np.pi * 120)
        dt = 1 / WHISPER_RATE
        alpha = rc / (rc + dt)
        mixed = lfilter([alpha, -alpha], [1.0, -alpha], mixed).astype(np.float32)
        peak = float(np.max(np.abs(mixed))) if mixed.size else 0.0
        if peak > 1:
            mixed /= peak
        return mixed
    except Exception:
        return audio


def clean_words(words: list[dict], length: float) -> list[dict]:
    """Sort words, keep them inside the clip and stop them overlapping."""
    cleaned: list[dict] = []
    for item in sorted(words, key=lambda w: w["start"]):
        text = item["word"].strip()
        start = max(0.0, item["start"])
        if cleaned:
            start = max(start, cleaned[-1]["start"] + MIN_WORD_SEC)
        end = min(max(item["end"], start + MIN_WORD_SEC), length)
        if not text or end - start < MIN_WORD_SEC / 2:
            continue
        if cleaned:
            cleaned[-1]["end"] = min(cleaned[-1]["end"], round(start, 3))
        entry = {"word": text, "start": round(start, 3), "end": round(end, 3)}
        if item.get("break_before"):
            entry["break_before"] = True
        cleaned.append(entry)
    return cleaned


def tighten_after_pauses(words: list[dict]) -> list[dict]:
    """Start words that follow a pause closer to when they're actually sung.

    Whisper tends to stretch such a word back into the silence. Its end time is
    reliable, so cap its length using the pace of the other words in the clip.
    """
    gaps = [w["start"] - (words[i - 1]["end"] if i else 0) for i, w in enumerate(words)]
    # Letters plus one, so short words like "I" get a realistic length.
    pace = [
        (w["end"] - w["start"]) / (len(w["word"]) + 1)
        for w, gap in zip(words, gaps) if gap <= PAUSE_SEC
    ]
    if not pace:
        return words
    limit = 1.5 * float(np.median(pace))
    return [
        {**w, "start": round(max(w["start"], w["end"] - limit * (len(w["word"]) + 1)), 3)}
        if gap > PAUSE_SEC else w
        for w, gap in zip(words, gaps)
    ]


def replace_section(old: dict, words: list[dict], start: float, end: float) -> dict:
    """Put a section's new words into lyrics that cover more of the song."""
    base = old["trim_start"]
    kept = [w for w in old["words"] if not start <= base + (w["start"] + w["end"]) / 2 < end]
    moved = [
        {**w, "start": round(w["start"] + start - base, 3), "end": round(w["end"] + start - base, 3)}
        for w in words
    ]
    return {**old, "words": clean_words([*kept, *moved], old["trim_end"] - base)}


def transcribe(path: Path, start: float, end: float, model_name: str) -> list[dict]:
    import whisper  # slow to import, so only load it when it's needed

    audio = emphasize_vocals(slice_audio(path, start, end))
    with _lock:  # one at a time; the model isn't safe to share between threads
        if model_name not in _models:
            try:
                _models[model_name] = whisper.load_model(model_name)
            except OSError as error:
                raise TranscriptionError(
                    "The Whisper model couldn't be downloaded. "
                    "Connect to the internet once, then try again."
                ) from error
        result = _models[model_name].transcribe(
            audio,
            word_timestamps=True,
            fp16=False,
            # Stops one misheard line repeating through the rest of the clip.
            condition_on_previous_text=False,
            temperature=0.0,
        )
    words = [word for segment in result["segments"] for word in segment["words"]]
    cleaned = clean_words(
        [{"word": w["word"], "start": float(w["start"]), "end": float(w["end"])} for w in words],
        end - start,
    )
    return tighten_after_pauses(cleaned)
