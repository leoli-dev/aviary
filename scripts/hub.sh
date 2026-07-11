#!/bin/sh
# Aviary hub control: scripts/hub.sh {start|stop|restart|status|logs}
# The hub supervises engine workers itself; this script only manages the hub.
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="$(sed -n 's/^port = \([0-9]*\)/\1/p' "$ROOT/config.toml" | head -1)"
PORT="${PORT:-5050}"
LOG="$ROOT/data/logs/hub.log"

pid() { lsof -ti ":$PORT" -sTCP:LISTEN 2>/dev/null || true; }

case "${1:-status}" in
  start)
    if [ -n "$(pid)" ]; then echo "already running on :$PORT (pid $(pid))"; exit 0; fi
    mkdir -p "$ROOT/data/logs"
    (cd "$ROOT/hub" && nohup uv run tts-hub >> "$LOG" 2>&1 &)
    for _ in $(seq 1 30); do
      sleep 1
      if [ -n "$(pid)" ]; then echo "hub up on http://localhost:$PORT (pid $(pid))"; exit 0; fi
    done
    echo "hub failed to start — see $LOG" >&2; exit 1
    ;;
  stop)
    P="$(pid)"
    if [ -z "$P" ]; then echo "not running"; exit 0; fi
    kill $P
    for _ in $(seq 1 10); do sleep 1; [ -z "$(pid)" ] && { echo "stopped"; exit 0; }; done
    kill -9 $P 2>/dev/null || true
    echo "stopped (forced)"
    ;;
  restart)
    "$0" stop; "$0" start
    ;;
  status)
    P="$(pid)"
    if [ -n "$P" ]; then
      echo "running on http://localhost:$PORT (pid $P)"
      curl -s "localhost:$PORT/api/engines" | python3 -c "
import json, sys
for e in json.load(sys.stdin):
    print('  %-12s %-10s :%s' % (e['id'], e['status'], e['port']))" 2>/dev/null || true
    else
      echo "not running"
    fi
    ;;
  logs)
    tail -f "$LOG"
    ;;
  *)
    echo "usage: $0 {start|stop|restart|status|logs}" >&2; exit 2
    ;;
esac
