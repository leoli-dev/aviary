"""VoxCPM2 adapter (mlx-audio) — port of tts-server-voxcpm.

Voice paradigms: natural-language description (mlx `instruct`, sent by
clients as `control`) and reference-audio cloning. Params mirror the
standalone server: seed / cfg_value / inference_timesteps.
"""
from __future__ import annotations

import logging
import os

log = logging.getLogger("engine.voxcpm")

DEFAULT_MODEL = "mlx-community/VoxCPM2-8bit"


class VoxCPMEngine:
    capabilities = {
        "engine": "voxcpm",
        "voice_modes": ["description", "reference_audio"],
        "voices": [],
        "languages": ["zh", "en"],
        "params": [
            {"name": "cfg_value", "type": "float", "min": 1.0, "max": 4.0,
             "default": 2.0, "step": 0.1,
             "label": {"en": "CFG (voice adherence)",
                       "fr": "CFG (fidélité de la voix)",
                       "zh": "CFG(音色贴合度)"}},
            {"name": "inference_timesteps", "type": "int", "min": 4, "max": 40,
             "default": 10,
             "label": {"en": "Diffusion steps (quality↔speed)",
                       "fr": "Étapes de diffusion (qualité↔vitesse)",
                       "zh": "扩散步数(质量↔速度)"}},
            {"name": "seed", "type": "int", "default": None, "label": "Seed"},
        ],
        "formats": ["wav", "mp3"],
        "sample_rate": 48000,
        "max_chunk_chars": 600,
    }

    def __init__(self):
        self.model_id = os.environ.get("VOXCPM_MODEL", DEFAULT_MODEL)
        self._model = None
        self._sr = 48000

    def load(self) -> None:
        from mlx_audio.tts.utils import load
        log.info("loading %s ...", self.model_id)
        self._model = load(self.model_id)
        self._sr = int(getattr(self._model, "sample_rate", 48000))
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
            "cfg_value": float(params.get("cfg_value") or 2.0),
            "inference_timesteps": int(params.get("inference_timesteps") or 10),
        }
        control = params.get("control") or params.get("voice")
        if control and not ref_audio:
            kw["instruct"] = str(control)
        if ref_audio is not None:
            kw["ref_audio"] = ref_audio
            if ref_text:
                kw["ref_text"] = ref_text
        result = next(self._model.generate(text, **kw))
        mx.eval(result.audio)  # realize on this (the inference) thread
        return np.asarray(result.audio, dtype=np.float32), self._sr
