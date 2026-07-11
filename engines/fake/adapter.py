"""Fake engine: renders text as audible test tones (one beep per word).

Exists to exercise every hub feature — process supervision, capabilities
forms, jobs, cloning (echoes the reference audio back, slowed) — with zero
model weights and instant startup.
"""
from __future__ import annotations

import time

import numpy as np

SR = 24000

WAVEFORMS = {
    "sine": lambda ph: np.sin(2 * np.pi * ph),
    "square": lambda ph: np.sign(np.sin(2 * np.pi * ph)),
    "triangle": lambda ph: 2 * np.abs(2 * (ph % 1) - 1) - 1,
}


class FakeEngine:
    capabilities = {
        "engine": "fake",
        "voice_modes": ["preset_list", "reference_audio"],
        "voices": [{"id": w, "label": w.title()} for w in WAVEFORMS],
        "languages": ["zh", "en"],
        "params": [
            {"name": "pitch_hz", "type": "float", "min": 80, "max": 2000,
             "default": 440, "step": 10,
             "label": {"en": "Pitch (Hz)", "fr": "Hauteur (Hz)",
                       "zh": "音高(Hz)"}},
            {"name": "beep_sec", "type": "float", "min": 0.05, "max": 1.0,
             "default": 0.15, "step": 0.05,
             "label": {"en": "Beep length (s)", "fr": "Durée du bip (s)",
                       "zh": "蜂鸣时长(秒)"}},
            {"name": "delay_sec", "type": "float", "min": 0, "max": 30,
             "default": 0, "step": 0.5,
             "label": {"en": "Simulated latency (s)", "fr": "Latence simulée (s)",
                       "zh": "模拟延迟(秒)"}},
            {"name": "seed", "type": "int", "default": None, "label": "Seed"},
        ],
        "formats": ["wav", "mp3"],
        "sample_rate": SR,
        "max_chunk_chars": 200,
    }

    def load(self) -> None:
        time.sleep(1.0)  # visible "loading" window for the dashboard

    def synthesize(self, text: str, params: dict,
                   ref_audio: str | None = None,
                   ref_text: str | None = None) -> tuple[np.ndarray, int]:
        delay = float(params.get("delay_sec") or 0)
        if delay:
            time.sleep(delay)
        if ref_audio is not None:
            import soundfile as sf
            wav, sr = sf.read(ref_audio, dtype="float32", always_2d=False)
            if wav.ndim > 1:
                wav = wav.mean(axis=1)
            return wav[::2].astype(np.float32), sr // 2  # crude half-speed echo

        pitch = float(params.get("pitch_hz") or 440)
        beep = float(params.get("beep_sec") or 0.15)
        shape = WAVEFORMS.get(str(params.get("voice") or "sine"),
                              WAVEFORMS["sine"])
        rng = np.random.default_rng(params.get("seed") or 0)
        words = max(1, len(text.split()) if " " in text.strip() else len(text) // 2)
        pieces = []
        for i in range(min(words, 200)):
            f = pitch * (1 + 0.2 * float(rng.standard_normal()))
            t = np.arange(int(SR * beep)) / SR
            tone = shape(f * t) * np.hanning(t.shape[0])
            pieces += [tone.astype(np.float32),
                       np.zeros(int(SR * 0.05), dtype=np.float32)]
        return np.concatenate(pieces) * 0.5, SR
