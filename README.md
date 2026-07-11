# macos-tts-hub

Unified local TTS engine manager for Apple Silicon Macs.

One hub process (FastAPI management plane + WebUI on `:5050`) supervises
per-engine worker processes, each in its own isolated uv venv — because the
engines' Python dependencies are mutually incompatible. Every worker speaks a
common OpenAI-style HTTP contract (`POST /v1/audio/speech`, `POST /clone`,
`GET /capabilities`) plus optional legacy dialects, on stable per-engine ports.

## Engines (all implemented and verified)

RTF measured on this machine (Apple Silicon, 128 GB); output verified by
whisper transcription round-trips.

| Engine | Port | Backend | Voice paradigm | RTF |
|---|---|---|---|---|
| VoxCPM2 | 5077 | mlx-audio 8-bit | description (instruct) + cloning | ~0.44 |
| MOSS-TTS-Nano | 5075 | mlx-audio | cloning (+ `/api/generate` legacy dialect) | ~1.5 |
| MeloTTS | 5065 | PyTorch CPU (Py3.11) | fixed presets (ZH mix, EN accents) | ~0.48 |
| Qwen3-TTS 1.7B Base | 5051 | mlx-audio 8-bit | default voice + 3s cloning (needs transcript) | ~0.24 warm |
| IndexTTS2 | 5052 | solar2ain/mlx-indextts + 8-bit MLX weights | cloning + 8-emotion control | ~1.4 |
| GPT-SoVITS v2ProPlus | 5053 | official api_v2.py subprocess (Py3.10, CPU) | cloning (fine-tune offline) | ~0.39 |
| F5-TTS | 5054 | f5-tts-mlx | cloning (needs transcript) | ~0.54 |
| fake | 5099 | none | test tones; exercises the whole pipeline | — |

Notes: the mlx-audio IndexTTS 1.5 port skips words mid-sentence (verified by
transcription) — that's why IndexTTS2 uses a dedicated runtime. CosyVoice and
ChatTTS were evaluated and dropped; they stay on the Windows box.

### Adding an engine

Create `engines/<name>/` with three files (copy `engines/fake/` as a
template):

- `engine.toml` — name/title, port, python version, `module = "adapter:Class"`,
  optional `[install]` brew/post steps;
- `pyproject.toml` — the engine's own deps + `tts-hub-sdk` path dependency;
- `adapter.py` — a class with `capabilities`, `load()`, and
  `synthesize(text, params, ref_audio, ref_text) -> (waveform, sample_rate)`.

Then click 设置 → 重新扫描引擎 (or restart the hub). First start creates
the venv, runs `install.post`, and downloads weights. The WebUI needs zero
changes — forms render from the engine's `capabilities`.

### Removing an engine

Stop it, delete (or move away) its `engines/<name>/` directory, rescan.
Per-engine overrides (port, autostart, idle unload) live under `[engines]`
in `config.toml`, editable from the Settings page.

## Run

```bash
cd hub && uv run tts-hub          # WebUI + API on http://localhost:5050
```

Workers install their own venv on first start (uv sync + manifest
`install.post` steps) and download model weights on first load. Engines
default to stopped; start them from the Dashboard, or just submit a
generation — the hub lazy-starts the engine. Idle engines unload after
`idle_unload_min` (default 30 min) to protect unified memory.

## WebUI

Five pages — Dashboard (engine cards: status LED, memory, RTF, start/stop,
live logs via SSE), Studio (capability-driven generation forms, waveform
player, download, A/B multi-engine compare), Voices (reference-voice library
for cloning: upload, validate, preview, reuse by id), History, Settings
(config.toml editing + engine rescan). Long generations run as background
jobs (`202 + job id`, SSE progress, cancellable, hub-side text chunking).
Responsive desktop + mobile, follows system dark/light with a manual
override.

Stack (no build step): FastAPI + sse-starlette; Preact 10 + htm + signals as
vendored ESM; Pico.css v2 (conditional) + custom properties; wavesurfer.js
v7. Audio is always served via `FileResponse` (Safari needs Range/206); SSE
never passes through gzip.

## Layout

```
hub/        FastAPI management plane + static WebUI (Py3.12)
sdk/        tts_hub_sdk — shared worker layer: unified HTTP contract,
            param coercion, wav/mp3 encoding, single-thread inference
            executor, orphan self-exit
engines/    one directory per engine: engine.toml + pyproject + adapter.py
config.toml global config + per-engine overrides (written by Settings page)
data/       runtime state (gitignored): audio, voices, logs, hub.db
```

Clients: [audio-book-maker](https://github.com/leoli-dev)'s providers point
at the same ports the Windows box used — zero-change migration. The MOSS
worker keeps the legacy multipart `/api/generate` (base64 JSON) dialect.

Design/decision history lives in the private devlog
(`project-devlog/projects/macos-tts-hub/`).
