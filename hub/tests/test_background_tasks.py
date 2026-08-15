"""Detached background work must outlive garbage collection and report failures."""
from __future__ import annotations

import ast
import asyncio
import gc
import logging
from pathlib import Path

from tts_hub.aio import pending, spawn


def test_spawned_task_survives_gc_and_is_released_when_done():
    async def scenario():
        started = asyncio.Event()

        async def work():
            started.set()
            await asyncio.sleep(0.05)
            return "finished"

        task = spawn(work(), name="unit")
        assert task in pending()
        del task            # the caller drops its reference immediately
        await started.wait()
        gc.collect()        # the loop alone would not keep it alive
        assert len(pending()) == 1
        survivor = next(iter(pending()))
        assert await survivor == "finished"
        await asyncio.sleep(0)
        assert pending() == set()

    asyncio.run(scenario())


def test_spawned_failure_is_logged_instead_of_swallowed(caplog):
    async def boom():
        raise RuntimeError("worker exploded")

    with caplog.at_level(logging.ERROR, logger="hub.aio"):
        async def scenario():
            task = spawn(boom(), name="explode")
            await asyncio.gather(task, return_exceptions=True)
            await asyncio.sleep(0)

        asyncio.run(scenario())

    assert "background task explode failed" in caplog.text
    assert "worker exploded" in caplog.text
    assert pending() == set()


def test_cancelled_task_is_not_reported_as_a_failure(caplog):
    with caplog.at_level(logging.ERROR, logger="hub.aio"):
        async def scenario():
            task = spawn(asyncio.sleep(5), name="cancelled")
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            await asyncio.sleep(0)

        asyncio.run(scenario())

    assert caplog.text == ""
    assert pending() == set()


def test_no_detached_create_task_calls_remain():
    """Lifecycle work must go through spawn(), or it can vanish mid-flight.

    A create_task whose result is stored (``self._tasks = [...]``) keeps its
    own strong reference; only the discarded ones are the hazard.
    """
    package = Path(__file__).resolve().parents[1] / "tts_hub"
    offenders = []
    for source in sorted(package.glob("*.py")):
        if source.name == "aio.py":
            continue
        tree = ast.parse(source.read_text())
        for node in ast.walk(tree):
            if not isinstance(node, ast.Expr) or not isinstance(node.value, ast.Call):
                continue
            if ast.unparse(node.value.func).endswith("asyncio.create_task"):
                offenders.append(f"{source.name}:{node.lineno}")
    assert offenders == [], f"use spawn() instead: {offenders}"
