# macos-tts-hub

Unified local TTS engine manager for Apple Silicon Macs.
[中文说明 →](README_CN.md)

One hub process (FastAPI management plane + WebUI on `:5050`) supervises
per-engine worker processes, each in its own isolated uv venv — because the
engines' Python dependencies are mutually incompatible. Every worker speaks a
common OpenAI-style HTTP contract (`POST /v1/audio/speech`, `POST /clone`,
`GET /capabilities`) plus optional legacy dialects, on stable per-engine ports.

## Engines (all implemented and verified)

RTF measured on this machine (Apple Silicon, 128 GB); every engine's output
was verified by a whisper transcription round-trip (transcript matches the
input text).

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

## Run

```bash
cd hub && uv run tts-hub          # WebUI + API on http://localhost:5050
```

Workers install their own venv on first start (`uv sync` + the manifest's
`install.post` steps) and download model weights on first load. Engines
default to stopped; start them from the Dashboard, or just submit a
generation — the hub lazy-starts the engine. Idle engines unload after
`idle_unload_min` (default 30 min) to protect unified memory.

## How configuration works (two layers)

**Layer 1 — engine defaults: `engines/<id>/engine.toml`.** Each engine
ships its own manifest. This is where an engine's port, Python version,
backend, adapter module, autostart, idle-unload timeout, and install steps
are declared:

```toml
[engine]
name = "melotts"
title = "MeloTTS"
port = 5065
backend = "pytorch-cpu"
python = "3.11"
module = "adapter:MeloEngine"     # class inside the engine's adapter.py
autostart = false
idle_unload_min = 30              # minutes idle before auto-unload; 0 = resident

[install]                          # one-time steps on first start
brew = ["mecab"]                   # informational (checked by you, not auto-run)
post = ["python -m unidic download"]   # run inside the fresh venv
```

Model choice is engine-specific and set via env vars read by the adapter
(e.g. `VOXCPM_MODEL`, `QWEN3_TTS_MODEL`, `INDEXTTS_MODEL`, `F5_MODEL`,
`MOSS_MODEL`, `MELO_LANG`) — see each engine's `adapter.py` header.

**Layer 2 — your overrides: `config.toml` at the repo root.** Written by
the Settings page (or edit by hand). It holds hub-level settings plus
per-engine overrides on top of the manifest defaults — so it stays small
until you actually override something:

```toml
[hub]
host = "0.0.0.0"        # 0.0.0.0 = reachable from the LAN (iPhone)
port = 5050

[engines.melotts]
port = 5066             # override the manifest's port
autostart = true
idle_unload_min = 0     # keep resident
env = { MELO_LANG = "ZH" }   # extra env for the worker (e.g. model variant)
```

Precedence: `config.toml` override > `engine.toml` default. Overrides for a
running engine apply on its next start.

## Adding an engine

Create `engines/<name>/` with three files (copy `engines/fake/` as a
template):

1. `engine.toml` — the manifest shown above;
2. `pyproject.toml` — the engine's own dependencies plus the shared SDK:

   ```toml
   [project]
   name = "tts-engine-myengine"
   requires-python = ">=3.12"
   dependencies = ["some-tts-lib", "tts-hub-sdk"]

   [tool.uv.sources]
   tts-hub-sdk = { path = "../../sdk", editable = true }
   ```

3. `adapter.py` — one class with a `capabilities` dict, `load()`, and
   `synthesize(text, params, ref_audio=None, ref_text=None)` returning
   `(waveform, sample_rate)`. The `capabilities` dict declares voice modes,
   parameter schema, languages, formats — the WebUI renders its form from
   it, so no UI changes are ever needed.

Then click 设置 → 重新扫描引擎 (or restart the hub). The first start
creates the venv, runs `install.post`, and downloads weights.

## Removing an engine

Stop it, delete (or move away) its `engines/<name>/` directory, and rescan.
Its overrides in `config.toml` (if any) can be deleted too.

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
config.toml hub settings + per-engine overrides (see "How configuration works")
data/       runtime state (gitignored): audio, voices, logs, hub.db
```

Clients: [audio-book-maker](https://github.com/leoli-dev)'s providers point
at the same ports the Windows box used — zero-change migration. The MOSS
worker keeps the legacy multipart `/api/generate` (base64 JSON) dialect.

Design/decision history lives in the private devlog
(`project-devlog/projects/macos-tts-hub/`).
