"""Hub-side audio utilities: probe/normalize uploads, concat chunks, encode."""
from __future__ import annotations

import io
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf


def decode_wav_bytes(data: bytes) -> tuple[np.ndarray, int]:
    wav, sr = sf.read(io.BytesIO(data), dtype="float32", always_2d=False)
    if wav.ndim > 1:
        wav = wav.mean(axis=1)
    return wav.astype(np.float32), int(sr)


def concat_wavs(parts: list[tuple[np.ndarray, int]],
                gap_s: float = 0.15) -> tuple[np.ndarray, int]:
    """Join same-engine chunks with a short silence gap."""
    sr = parts[0][1]
    gap = np.zeros(int(sr * gap_s), dtype=np.float32)
    pieces: list[np.ndarray] = []
    for i, (wav, wsr) in enumerate(parts):
        if wsr != sr:  # engines are consistent per-run; resample defensively
            wav = resample_linear(wav, wsr, sr)
        if i:
            pieces.append(gap)
        pieces.append(wav)
    return np.concatenate(pieces), sr


def resample_linear(wav: np.ndarray, src: int, dst: int) -> np.ndarray:
    if src == dst:
        return wav
    n = int(round(len(wav) * dst / src))
    return np.interp(np.linspace(0, len(wav) - 1, n),
                     np.arange(len(wav)), wav).astype(np.float32)


def write_wav(path: Path, wav: np.ndarray, sr: int) -> int:
    sf.write(path, wav, sr, format="WAV", subtype="PCM_16")
    return path.stat().st_size


def wav_to_mp3_file(wav_path: Path, mp3_path: Path, bitrate: str = "128k") -> int:
    proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
         "-i", str(wav_path), "-b:a", bitrate, str(mp3_path)],
        capture_output=True)
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg mp3 encode failed: {proc.stderr.decode()[:300]}")
    return mp3_path.stat().st_size


def normalize_upload(data: bytes, out_path: Path) -> dict:
    """ffmpeg any-container -> mono 16-bit wav; returns probe metadata.

    Raises RuntimeError with ffmpeg's message on undecodable input.
    """
    proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
         "-i", "pipe:0", "-ac", "1", "-sample_fmt", "s16", str(out_path)],
        input=data, capture_output=True)
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.decode("utf-8", "replace")[:300]
                           or "ffmpeg could not decode the upload")
    info = sf.info(str(out_path))
    wav, sr = sf.read(str(out_path), dtype="float32", always_2d=False)
    peak = float(np.abs(wav).max()) if len(wav) else 0.0
    rms = float(np.sqrt((wav ** 2).mean())) if len(wav) else 0.0
    return {
        "duration": round(info.duration, 3),
        "sample_rate": int(info.samplerate),
        "size": out_path.stat().st_size,
        "peak": round(peak, 4),
        "rms": round(rms, 5),
        "warnings": upload_warnings(info.duration, int(info.samplerate), peak, rms),
    }


def upload_warnings(duration: float, sr: int, peak: float, rms: float) -> list[str]:
    # Canonical English phrasings — the WebUI translates these known
    # patterns (static/js/i18n.js); keep wording and units in sync.
    w = []
    if duration < 3:
        w.append(f"Quite short ({duration:.1f} s) — "
                 "3–30 s of reference audio works best")
    if duration > 30:
        w.append(f"Quite long ({duration:.0f} s) — "
                 "most engines use only the first ~10–30 s")
    if sr < 16000:
        w.append(f"Low sample rate ({sr} Hz) — clone fidelity may suffer")
    if peak >= 0.999:
        w.append("Clipping detected")
    if rms < 0.005:
        w.append("Very low volume — near silence")
    return w
