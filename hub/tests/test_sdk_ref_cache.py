"""The worker's reference-audio cache must not grow without bound."""
from __future__ import annotations

import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "sdk"))

from tts_hub_sdk.server import (  # noqa: E402  (needs the path above)
    REF_CACHE_TTL_S, _cache_ref_audio, _prune_ref_cache,
)


def _age(path: Path, seconds: float) -> None:
    stamp = time.time() - seconds
    os.utime(path, (stamp, stamp))


def test_pruning_drops_only_clips_past_the_ttl(tmp_path: Path):
    fresh = tmp_path / "fresh.wav"
    fresh.write_bytes(b"new")
    stale = tmp_path / "stale.wav"
    stale.write_bytes(b"old")
    _age(stale, REF_CACHE_TTL_S + 60)

    assert _prune_ref_cache(str(tmp_path)) == 1
    assert fresh.exists()
    assert not stale.exists()


def test_reusing_a_cached_clip_keeps_it_alive(tmp_path: Path):
    data = b"reference audio bytes"
    path = Path(_cache_ref_audio(str(tmp_path), data, ".wav"))
    _age(path, REF_CACHE_TTL_S + 60)

    # A clone request for the same voice must renew it, not just read it.
    assert _cache_ref_audio(str(tmp_path), data, ".wav") == str(path)
    assert _prune_ref_cache(str(tmp_path)) == 0
    assert path.exists()


def test_identical_bytes_are_stored_once(tmp_path: Path):
    data = b"same voice"
    first = _cache_ref_audio(str(tmp_path), data, ".wav")
    second = _cache_ref_audio(str(tmp_path), data, ".wav")
    assert first == second
    assert len(list(tmp_path.iterdir())) == 1
    assert Path(first).read_bytes() == data


def test_pruning_survives_a_missing_directory(tmp_path: Path):
    assert _prune_ref_cache(str(tmp_path / "never-created")) == 0


def test_pruning_ignores_subdirectories(tmp_path: Path):
    nested = tmp_path / "nested"
    nested.mkdir()
    _age(nested, REF_CACHE_TTL_S + 60)
    assert _prune_ref_cache(str(tmp_path)) == 0
    assert nested.exists()
