"""IndexTTS 1.5 adapter (mlx-audio) — zero-shot cloning, clone-only.

IndexTTS2 (community MLX weights) is a separate spike; 1.5 is the
mlx-audio-official model. Reference transcript is not used by this model.
"""
from __future__ import annotations

import logging
import os

log = logging.getLogger("engine.indextts")

DEFAULT_MODEL = "mlx-community/IndexTTS-1.5"


class IndexTTSEngine:
    capabilities = {
        "engine": "indextts",
        "voice_modes": ["reference_audio"],
        "voices": [],
        "languages": ["zh", "en"],
        "params": [
            {"name": "max_tokens", "type": "int", "min": 500, "max": 8000,
             "default": 5000, "label": "最大 token 数"},
            {"name": "seed", "type": "int", "default": None, "label": "Seed"},
        ],
        "formats": ["wav", "mp3"],
        "sample_rate": 24000,
        "max_chunk_chars": 250,   # ~600-token chunk guidance from research
    }

    def __init__(self):
        self.model_id = os.environ.get("INDEXTTS_MODEL", DEFAULT_MODEL)
        self._model = None
        self._sr = 24000

    def _prepare_local(self) -> str:
        """mlx-community/IndexTTS-1.5's config.json predates mlx-audio's
        required ``tokenizer_name`` field. Build a local shim dir: symlinks
        to the snapshot plus a patched config.json."""
        import json
        from pathlib import Path
        from huggingface_hub import snapshot_download
        src = Path(snapshot_download(self.model_id))
        local = Path(__file__).resolve().parent / "model"
        local.mkdir(exist_ok=True)
        for f in src.iterdir():
            dst = local / f.name
            if f.name != "config.json" and not dst.exists():
                dst.symlink_to(f)
        cfg = json.loads((src / "config.json").read_text())
        cfg.setdefault("tokenizer_name", str(local))
        (local / "config.json").write_text(json.dumps(cfg))
        return str(local)

    def load(self) -> None:
        from mlx_audio.tts.utils import load
        log.info("loading %s ...", self.model_id)
        self._model = load(self._prepare_local())
        self._sr = int(getattr(self._model, "sample_rate", 24000))
        self.capabilities["sample_rate"] = self._sr
        log.info("model loaded (sample_rate=%d)", self._sr)

    def synthesize(self, text: str, params: dict,
                   ref_audio: str | None = None,
                   ref_text: str | None = None):
        import mlx.core as mx
        import numpy as np
        if ref_audio is None:
            raise ValueError("IndexTTS 需要参考音频(克隆模式);请选择参考音")
        if params.get("seed") is not None:
            try:
                mx.random.seed(int(params["seed"]))
            except (TypeError, ValueError):
                pass
        result = next(self._model.generate(
            text, ref_audio=ref_audio,
            max_tokens=int(params.get("max_tokens") or 5000)))
        mx.eval(result.audio)
        return np.asarray(result.audio, dtype=np.float32), self._sr
