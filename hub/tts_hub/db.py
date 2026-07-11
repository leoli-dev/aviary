"""SQLite persistence for history and voices (stdlib, WAL, single writer)."""
from __future__ import annotations

import sqlite3
import threading
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS history (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  engine TEXT NOT NULL,
  text TEXT NOT NULL,
  voice_mode TEXT,
  voice TEXT,
  voice_id TEXT,
  params TEXT,
  format TEXT,
  duration REAL,
  rtf REAL,
  sample_rate INTEGER,
  path TEXT,
  size INTEGER
);
CREATE TABLE IF NOT EXISTS voices (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  name TEXT NOT NULL,
  transcript TEXT,
  language TEXT,
  duration REAL,
  sample_rate INTEGER,
  path TEXT,
  size INTEGER
);
"""

MIGRATIONS = [
    "ALTER TABLE voices ADD COLUMN warnings TEXT",
]


class DB:
    def __init__(self, path: Path):
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._conn.executescript(SCHEMA)
        for m in MIGRATIONS:
            try:
                self._conn.execute(m)
            except sqlite3.OperationalError:
                pass  # column already exists

    def execute(self, sql: str, args: tuple = ()) -> None:
        with self._lock, self._conn:
            self._conn.execute(sql, args)

    def query(self, sql: str, args: tuple = ()) -> list[dict]:
        with self._lock:
            rows = self._conn.execute(sql, args).fetchall()
        return [dict(r) for r in rows]

    def one(self, sql: str, args: tuple = ()) -> dict | None:
        rows = self.query(sql, args)
        return rows[0] if rows else None
