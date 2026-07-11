# tts-hub

Unified local TTS engine manager for Apple Silicon Macs (planning stage).

One hub process (FastAPI management plane + WebUI on `:5050`) supervises
per-engine worker processes, each in its own isolated uv venv — because the
engines' Python dependencies are mutually incompatible. Every worker speaks a
common OpenAI-style HTTP contract (`POST /v1/audio/speech`, `POST /clone`)
plus optional legacy dialects, on stable per-engine ports.

Planned engines (migrating from a Windows/RTX-5070 box):

| Engine | Port | Backend plan |
|---|---|---|
| VoxCPM2 | 5077 | mlx-audio (port of [tts-server-voxcpm](https://github.com/leoli-dev/tts-server-voxcpm)) |
| MOSS-TTS-Nano | 5075 | mlx-audio (ONNX fallback) |
| MeloTTS | 5065 | PyTorch CPU (Py3.11 venv) |
| CosyVoice 2/3 | 5055 | mlx-audio-plus fork (spike first) |
| ChatTTS | 5076 | optional — PyTorch CPU (may stay on Windows) |

Adding a new engine = dropping an `engines/<name>/` directory with an
`engine.toml` manifest and a small adapter class; the hub discovers it at
startup. WebUI provides start/stop, logs, a synthesis test bench with
capability-driven forms, and A/B comparison across engines.

Status: research and architecture plan complete, implementation not started.
Plan lives in the private devlog (`project-devlog/projects/tts-hub/`).
