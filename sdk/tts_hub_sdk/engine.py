"""The one interface an engine adapter implements.

``capabilities`` drives the hub WebUI's dynamic form. Schema:

{
  "engine": "voxcpm",
  "voice_modes": ["description", "reference_audio"],
      # any of: "preset_list" | "seed" | "description" | "reference_audio" | "none"
  "voices": [{"id": "demo-1", "label": "Demo 1"}],   # for preset_list
  "languages": ["zh", "en"],
  "params": [   # generation params -> WebUI sliders/inputs, SDK coercion
    {"name": "cfg_value", "type": "float", "min": 1.0, "max": 5.0,
     "default": 2.0, "label": "CFG", "step": 0.1}
  ],
  # Any "label" (params or voices) is either a plain string (shown verbatim)
  # or an {"en": ..., "fr": ..., "zh": ...} dict — the WebUI picks the
  # active language and falls back to "en". Both forms are passed through
  # untouched by the SDK and the hub.
  "formats": ["wav", "mp3"],
  "sample_rate": 48000,
  "max_chunk_chars": 600    # 0 = engine handles arbitrary length itself
}
"""
from __future__ import annotations

from typing import Protocol, runtime_checkable

import numpy as np


@runtime_checkable
class Engine(Protocol):
    capabilities: dict

    def load(self) -> None:
        """Blocking model load. Called once, on the inference thread."""
        ...

    def synthesize(self, text: str, params: dict,
                   ref_audio: str | None = None,
                   ref_text: str | None = None) -> tuple[np.ndarray, int]:
        """Generate speech. Returns (waveform, sample_rate).

        ``params`` is already coerced against ``capabilities["params"]`` and
        may additionally carry ``voice`` (preset id), ``seed``, and
        ``control``/description depending on the engine's voice modes.
        ``ref_audio`` is a local file path when cloning; ``ref_text`` its
        optional transcript.
        """
        ...
