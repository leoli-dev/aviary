# macos-tts-hub

Unified local TTS engine manager for Apple Silicon Macs (planning stage).

One hub process (FastAPI management plane + WebUI on `:5050`) supervises
per-engine worker processes, each in its own isolated uv venv — because the
engines' Python dependencies are mutually incompatible. Every worker speaks a
common OpenAI-style HTTP contract (`POST /v1/audio/speech`, `POST /clone`)
plus optional legacy dialects, on stable per-engine ports.

Planned engines (first three migrate from a Windows/RTX-5070 box and keep
their legacy ports; CosyVoice and ChatTTS were evaluated and dropped — they
stay on Windows):

| Engine | Port | Backend plan | Phase |
|---|---|---|---|
| VoxCPM2 | 5077 | mlx-audio (port of [tts-server-voxcpm](https://github.com/leoli-dev/tts-server-voxcpm)) | P1 |
| MOSS-TTS-Nano | 5075 | mlx-audio (ONNX fallback) | P2 |
| MeloTTS | 5065 | PyTorch CPU (Py3.11 venv) | P2 |
| Qwen3-TTS | 5051 | mlx-audio (Apache-2.0, native Chinese, 3s cloning) | P3 |
| IndexTTS 1.5/2 | 5052 | mlx-audio 1.5; community MLX weights for v2 | P3 |
| GPT-SoVITS | 5053 | official api_v2 wrapped (MIT, fine-tuned cloning) | P4 |
| F5-TTS | 5054 | f5-tts-mlx | P4 |

Backlog candidates (one manifest each, when wanted): LongCat-AudioDiT,
Higgs Audio v2, ZipVoice. Watching: Fish-Speech/OpenAudio S2 (top quality,
weak macOS story today), VibeVoice, Zonos2.

Adding a new engine = dropping an `engines/<name>/` directory with an
`engine.toml` manifest and a small adapter class; the hub discovers it at
startup. WebUI provides start/stop, logs, a synthesis test bench with
capability-driven forms, and A/B comparison across engines.

Status: research and architecture plan complete, implementation not started.
Plan lives in the private devlog (`project-devlog/projects/tts-hub/`).
