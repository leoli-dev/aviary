"""Audio encoding helpers: waveform (numpy/mlx array) -> wav/mp3 bytes."""
from __future__ import annotations

import io
import shutil
import subprocess

import numpy as np
import soundfile as sf


def to_float32_mono(audio) -> np.ndarray:
    """Coerce an mlx array (or numpy) to a 1-D float32 numpy waveform."""
    arr = np.asarray(audio, dtype=np.float32)
    if arr.ndim > 1:
        # (channels, samples) or (samples, channels) -> mono by mean
        arr = arr.reshape(arr.shape[0], -1) if arr.shape[0] < arr.shape[-1] else arr.T
        arr = arr.mean(axis=0)
    return arr.reshape(-1)


def encode_wav(audio, sample_rate: int) -> bytes:
    wav = to_float32_mono(audio)
    buf = io.BytesIO()
    sf.write(buf, wav, sample_rate, format="WAV", subtype="PCM_16")
    return buf.getvalue()


def encode_mp3(audio, sample_rate: int, bitrate: str = "128k") -> bytes:
    """Encode to MP3 via ffmpeg (piped, no temp files)."""
    if shutil.which("ffmpeg") is None:
        raise RuntimeError("ffmpeg not found on PATH; cannot encode mp3")
    wav_bytes = encode_wav(audio, sample_rate)
    proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error",
         "-f", "wav", "-i", "pipe:0",
         "-b:a", bitrate, "-f", "mp3", "pipe:1"],
        input=wav_bytes, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg mp3 encode failed: {proc.stderr.decode('utf-8', 'replace')[:300]}")
    return proc.stdout


def encode(audio, sample_rate: int, response_format: str) -> tuple[bytes, str]:
    """Return (bytes, content_type) for the requested format."""
    fmt = (response_format or "wav").lower()
    if fmt == "mp3":
        return encode_mp3(audio, sample_rate), "audio/mpeg"
    # default and "wav"
    return encode_wav(audio, sample_rate), "audio/wav"
