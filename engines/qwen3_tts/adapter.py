"""Qwen3-TTS adapter (mlx-audio, Base variant).

Per the research notes the Base variant is the audiobook pick: the
CustomVoice/VoiceDesign variants carry a long-text splitting bug, while
Base does plain TTS (default voice) plus 3-second reference cloning.
Cloning REQUIRES the reference transcript (ICL mode) — voices without a
transcript get a clear error instead of garbage audio.
"""
from __future__ import annotations

import logging
import os

log = logging.getLogger("engine.qwen3_tts")

DEFAULT_MODEL = "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-8bit"


class Qwen3TTSEngine:
    capabilities = {
        "engine": "qwen3_tts",
        "voice_modes": ["preset_list", "reference_audio"],
        "voices": [{"id": "default",
                    "label": {"en": "Default voice", "fr": "Voix par défaut",
                              "zh": "默认音色"}}],
        "languages": ["zh", "en", "ja", "ko", "de", "fr", "es", "it", "pt", "ru"],
        "params": [
            {"name": "temperature", "type": "float", "min": 0.1, "max": 1.5,
             "default": 0.9, "step": 0.05,
             "label": {"en": "Temperature", "fr": "Température", "zh": "温度"}},
            {"name": "repetition_penalty", "type": "float", "min": 1.0, "max": 1.5,
             "default": 1.05, "step": 0.01,
             "label": {"en": "Repetition penalty", "fr": "Pénalité de répétition",
                       "zh": "重复惩罚"}},
            {"name": "seed", "type": "int", "default": None, "label": "Seed"},
        ],
        "formats": ["wav", "mp3"],
        "sample_rate": 24000,
        "max_chunk_chars": 500,
        "requires_ref_text": True,   # ICL cloning needs the transcript
    }

    def __init__(self):
        self.model_id = os.environ.get("QWEN3_TTS_MODEL", DEFAULT_MODEL)
        self._model = None
        self._sr = 24000

    def load(self) -> None:
        from mlx_audio.tts.utils import load
        log.info("loading %s ...", self.model_id)
        self._model = load(self.model_id)
        self._sr = int(getattr(self._model, "sample_rate", 24000))
        self.capabilities["sample_rate"] = self._sr
        log.info("model loaded (sample_rate=%d)", self._sr)

    def synthesize(self, text: str, params: dict,
                   ref_audio: str | None = None,
                   ref_text: str | None = None):
        import mlx.core as mx
        import numpy as np
        if params.get("seed") is not None:
            try:
                mx.random.seed(int(params["seed"]))
            except (TypeError, ValueError):
                pass
        kw = {
            "temperature": float(params.get("temperature") or 0.9),
            "repetition_penalty": float(params.get("repetition_penalty") or 1.05),
        }
        if ref_audio is not None:
            if not ref_text:
                raise ValueError(
                    "Qwen3-TTS cloning requires the reference transcript — "
                    "add a transcript to the reference voice")
            kw["ref_audio"] = ref_audio
            kw["ref_text"] = ref_text
        result = next(self._model.generate(text, **kw))
        mx.eval(result.audio)
        return np.asarray(result.audio, dtype=np.float32), self._sr
