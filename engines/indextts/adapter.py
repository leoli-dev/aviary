"""IndexTTS2 adapter — solar2ain/mlx-indextts runtime + community 8-bit
MLX weights (vanch007). Clone-only, with IndexTTS2's emotion control.

The mlx-audio port of IndexTTS 1.5 was tried first and skips words
mid-sentence (both mlx-community/IndexTTS and /IndexTTS-1.5); this
dedicated runtime reproduces text faithfully. Weights are non-commercial
(IndexTTS license).
"""
from __future__ import annotations

import logging
import os

log = logging.getLogger("engine.indextts")

DEFAULT_MODEL = "vanch007/mlx-indextts2-standard-8bit"
EMOTIONS = ["none", "happy", "angry", "sad", "afraid",
            "disgusted", "melancholic", "surprised", "calm"]


class IndexTTSEngine:
    capabilities = {
        "engine": "indextts",
        "voice_modes": ["reference_audio"],
        "voices": [],
        "languages": ["zh", "en"],
        "params": [
            {"name": "emotion", "type": "enum", "choices": EMOTIONS,
             "default": "none",
             "label": {"en": "Emotion", "fr": "Émotion", "zh": "情绪"}},
            {"name": "emo_alpha", "type": "float", "min": 0.0, "max": 1.0,
             "default": 0.6, "step": 0.05,
             "label": {"en": "Emotion strength", "fr": "Intensité de l'émotion",
                       "zh": "情绪强度"}},
            {"name": "temperature", "type": "float", "min": 0.1, "max": 1.5,
             "default": 0.8, "step": 0.05,
             "label": {"en": "Temperature", "fr": "Température", "zh": "温度"}},
            {"name": "speed", "type": "float", "min": 0.5, "max": 2.0,
             "default": 1.0, "step": 0.05,
             "label": {"en": "Speed", "fr": "Vitesse", "zh": "语速"}},
            {"name": "seed", "type": "int", "default": None, "label": "Seed"},
        ],
        "formats": ["wav", "mp3"],
        "sample_rate": 24000,
        "max_chunk_chars": 0,   # the runtime segments long text itself
    }

    def __init__(self):
        self.model_id = os.environ.get("INDEXTTS_MODEL", DEFAULT_MODEL)
        self._tts = None
        self._sr = 24000

    def load(self) -> None:
        from huggingface_hub import snapshot_download
        from mlx_indextts.generate_v2 import IndexTTSv2
        log.info("loading %s ...", self.model_id)
        path = snapshot_download(self.model_id)
        self._tts = IndexTTSv2(path)
        self._sr = int(getattr(self._tts, "sample_rate", 24000) or 24000)
        self.capabilities["sample_rate"] = self._sr
        log.info("model loaded (sample_rate=%d)", self._sr)

    def synthesize(self, text: str, params: dict,
                   ref_audio: str | None = None,
                   ref_text: str | None = None):
        import numpy as np
        if ref_audio is None:
            raise ValueError("IndexTTS2 requires a reference audio "
                             "(clone mode) — pick a reference voice")
        seed = None
        if params.get("seed") is not None:
            try:
                seed = int(params["seed"])
            except (TypeError, ValueError):
                pass
        emotion = params.get("emotion")
        audio = self._tts.generate(
            text=text,
            reference_audio=ref_audio,
            temperature=float(params.get("temperature") or 0.8),
            speed=float(params.get("speed") or 1.0),
            emotion=None if emotion in (None, "", "none") else str(emotion),
            emo_alpha=float(params.get("emo_alpha") or 0.6),
            seed=seed,
        )
        return np.asarray(audio, dtype=np.float32).reshape(-1), self._sr
