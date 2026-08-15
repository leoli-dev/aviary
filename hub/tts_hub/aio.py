"""Fire-and-forget task helper.

The event loop keeps only a weak reference to a task, so a bare
``asyncio.create_task`` for work nobody awaits can be garbage collected
mid-flight. Everything here holds a strong reference until the task
finishes, and surfaces failures that would otherwise be swallowed.
"""
from __future__ import annotations

import asyncio
import logging

log = logging.getLogger("hub.aio")

_BACKGROUND: set[asyncio.Task] = set()


def spawn(coro, *, name: str | None = None) -> asyncio.Task:
    """Run ``coro`` detached, keeping it alive and logging any failure."""
    task = asyncio.create_task(coro, name=name)
    _BACKGROUND.add(task)
    task.add_done_callback(_finished)
    return task


def _finished(task: asyncio.Task) -> None:
    _BACKGROUND.discard(task)
    if task.cancelled():
        return
    exc = task.exception()
    if exc is not None:
        log.error("background task %s failed", task.get_name(), exc_info=exc)


def pending() -> set[asyncio.Task]:
    """Tasks still running (tests and diagnostics)."""
    return set(_BACKGROUND)
