"""MeloTTS adapter — PyTorch CPU (MPS is broken upstream, issue #228).

Voice paradigm: fixed speaker presets per language model. The ZH model is
a single zh-mix-en voice; EN has five accents. Language model is chosen
by the preset id (e.g. "ZH", "EN-US"), loaded lazily and cached.
"""
from __future__ import annotations

import logging
import os

log = logging.getLogger("engine.melotts")

# preset id -> (language model, speaker key)
PRESETS = {
    "ZH": ("ZH", "ZH"),
    "EN-US": ("EN", "EN-US"),
    "EN-BR": ("EN", "EN-BR"),
    "EN-AU": ("EN", "EN-AU"),
    "EN-Default": ("EN", "EN-Default"),
}


class MeloEngine:
    capabilities = {
        "engine": "melotts",
        "voice_modes": ["preset_list"],
        "voices": [{"id": k,
                    "label": {"ZH": {"en": "Chinese (mixed zh/en)",
                                     "fr": "Chinois (mixte zh/en)",
                                     "zh": "中文(中英混读)"}}.get(k, k)}
                   for k in PRESETS],
        "languages": ["zh", "en"],
        "params": [
            {"name": "speed", "type": "float", "min": 0.5, "max": 2.0,
             "default": 1.0, "step": 0.05,
             "label": {"en": "Speed", "fr": "Vitesse", "zh": "语速"}},
            {"name": "sdp_ratio", "type": "float", "min": 0.0, "max": 1.0,
             "default": 0.2, "step": 0.05,
             "label": {"en": "SDP ratio (prosody variance)",
                       "fr": "Ratio SDP (variabilité prosodique)",
                       "zh": "SDP 比例(韵律随机性)"}},
        ],
        "formats": ["wav", "mp3"],
        "sample_rate": 44100,
        "max_chunk_chars": 0,   # MeloTTS splits text itself
    }

    def __init__(self):
        self._models: dict[str, object] = {}
        self._default_lang = os.environ.get("MELO_LANG", "ZH")

    def _get_model(self, lang: str):
        if lang not in self._models:
            # melo force-upgrades cpu->mps on macOS (chinese_bert.py) while
            # leaving the BERT model on CPU -> crash; and real MPS inference
            # is broken upstream (issue #228). Hide MPS entirely.
            import torch
            torch.backends.mps.is_available = lambda: False  # type: ignore[assignment]
            from melo.api import TTS
            log.info("loading MeloTTS language model %s (cpu) ...", lang)
            self._models[lang] = TTS(language=lang, device="cpu")
            log.info("MeloTTS %s loaded", lang)
        return self._models[lang]

    def load(self) -> None:
        self._get_model(self._default_lang)

    def synthesize(self, text: str, params: dict,
                   ref_audio: str | None = None,
                   ref_text: str | None = None):
        import numpy as np
        preset = str(params.get("voice") or self._default_lang)
        lang, speaker = PRESETS.get(preset, PRESETS["ZH"])
        model = self._get_model(lang)
        spk_id = model.hps.data.spk2id[speaker]
        wav = model.tts_to_file(
            text, spk_id, output_path=None,
            speed=float(params.get("speed") or 1.0),
            sdp_ratio=float(params.get("sdp_ratio") or 0.2),
            quiet=True)
        sr = int(model.hps.data.sampling_rate)
        return np.asarray(wav, dtype=np.float32), sr
