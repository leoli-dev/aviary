"""In-process SSE broadcaster: one firehose, per-client asyncio queues."""
from __future__ import annotations

import asyncio
import json
from typing import AsyncIterator


class Broadcaster:
    def __init__(self):
        self._subs: set[asyncio.Queue] = set()

    def publish(self, event: str, data: dict) -> None:
        for q in list(self._subs):
            try:
                q.put_nowait((event, data))
            except asyncio.QueueFull:
                pass  # slow client: drop rather than block the hub

    async def subscribe(self) -> AsyncIterator[tuple[str, dict]]:
        q: asyncio.Queue = asyncio.Queue(maxsize=256)
        self._subs.add(q)
        try:
            while True:
                yield await q.get()
        finally:
            self._subs.discard(q)


def sse_dict(event: str, data: dict) -> dict:
    return {"event": event, "data": json.dumps(data, ensure_ascii=False)}
