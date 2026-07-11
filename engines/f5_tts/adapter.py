"""F5-TTS adapter (f5-tts-mlx) — fast tier, zh/en cloning.

Keeps the model resident (the package's generate() reloads it per call).
Reference audio is resampled to the model's fixed 24 kHz; the reference
transcript is required (flow matching conditions on ref_text + text).
Without a chosen voice it falls back to the package's bundled English
reference sample.
"""
from __future__ import annotations

import logging
import os
import pkgutil
import tempfile

log = logging.getLogger("engine.f5_tts")

DEFAULT_MODEL = "lucasnewman/f5-tts-mlx"
BUILTIN_REF_TEXT = "Some call me nature, others call me mother nature."


class F5Engine:
    capabilities = {
        "engine": "f5_tts",
        "voice_modes": ["preset_list", "reference_audio"],
        "voices": [{"id": "builtin",
                    "label": {"en": "Built-in English sample",
                              "fr": "Voix d'exemple anglaise intégrée",
                              "zh": "内置英文样音"}}],
        "languages": ["zh", "en"],
        "params": [
            {"name": "steps", "type": "int", "min": 4, "max": 32,
             "default": 8,
             "label": {"en": "Diffusion steps",
                       "fr": "Étapes de diffusion",
                       "zh": "扩散步数"}},
            {"name": "cfg_strength", "type": "float", "min": 1.0, "max": 4.0,
             "default": 2.0, "step": 0.1, "label": "CFG"},
            {"name": "speed", "type": "float", "min": 0.5, "max": 2.0,
             "default": 1.0, "step": 0.05,
             "label": {"en": "Speed", "fr": "Vitesse", "zh": "语速"}},
            {"name": "seed", "type": "int", "default": None, "label": "Seed"},
        ],
        "formats": ["wav", "mp3"],
        "sample_rate": 24000,
        "max_chunk_chars": 250,   # long-text stability is F5's weak spot
        "requires_ref_text": True,   # flow matching conditions on the transcript
    }

    def __init__(self):
        self.model_id = os.environ.get("F5_MODEL", DEFAULT_MODEL)
        self._model = None
        self._builtin_ref: str | None = None

    def load(self) -> None:
        from f5_tts_mlx.cfm import F5TTS
        log.info("loading %s ...", self.model_id)
        self._model = F5TTS.from_pretrained(self.model_id)
        data = pkgutil.get_data("f5_tts_mlx", "tests/test_en_1_ref_short.wav")
        self._builtin_ref = os.path.join(tempfile.gettempdir(), "f5-builtin-ref.wav")
        with open(self._builtin_ref, "wb") as f:
            f.write(data or b"")
        log.info("model loaded")

    def synthesize(self, text: str, params: dict,
                   ref_audio: str | None = None,
                   ref_text: str | None = None):
        import mlx.core as mx
        import numpy as np
        import soundfile as sf
        from f5_tts_mlx.generate import (
            FRAMES_PER_SEC, SAMPLE_RATE, TARGET_RMS, convert_char_to_pinyin,
            estimated_duration)

        if ref_audio is None:
            ref_audio, ref_text = self._builtin_ref, BUILTIN_REF_TEXT
        elif not ref_text:
            raise ValueError(
                "F5-TTS cloning requires the reference transcript — "
                "add a transcript to the reference voice")

        audio, sr = sf.read(ref_audio, dtype="float32", always_2d=False)
        if audio.ndim > 1:
            audio = audio.mean(axis=1)
        if sr != SAMPLE_RATE:  # linear resample to the model's fixed 24 kHz
            n = int(round(len(audio) * SAMPLE_RATE / sr))
            audio = np.interp(np.linspace(0, len(audio) - 1, n),
                              np.arange(len(audio)), audio).astype(np.float32)
        audio = mx.array(audio)
        rms = mx.sqrt(mx.mean(mx.square(audio)))
        if rms < TARGET_RMS:
            audio = audio * TARGET_RMS / rms

        pin = convert_char_to_pinyin([(ref_text or "") + " " + text])
        # The bundled duration predictor collapses on Chinese input
        # (predicts ~ref length -> empty output after trimming); the
        # official char-count heuristic is reliable for zh/en.
        speed = float(params.get("speed") or 1.0)
        dur_frames = int(estimated_duration(audio, ref_text or "", text, speed)
                         * FRAMES_PER_SEC)
        seed = None
        if params.get("seed") is not None:
            try:
                seed = int(params["seed"])
            except (TypeError, ValueError):
                pass
        wave, _ = self._model.sample(
            mx.expand_dims(audio, axis=0),
            text=pin,
            duration=dur_frames,
            steps=int(params.get("steps") or 8),
            cfg_strength=float(params.get("cfg_strength") or 2.0),
            speed=speed,
            sway_sampling_coef=-1.0,
            seed=seed,
        )
        wave = wave[audio.shape[0]:]
        mx.eval(wave)
        return np.asarray(wave, dtype=np.float32), SAMPLE_RATE
