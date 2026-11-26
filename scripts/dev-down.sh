#!/usr/bin/env bash
# KARVON: backend va tunnelni to'xtatadi (baza ishlashda qoladi).
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; RUN="$ROOT/.run"
for n in backend tunnel frontend; do
  [ -f "$RUN/$n.pid" ] && kill "$(cat "$RUN/$n.pid")" 2>/dev/null && echo "$n to'xtatildi"; rm -f "$RUN/$n.pid"
done
pkill -f "cloudflared tunnel --no-autoupdate --url http://localhost:8000" 2>/dev/null || true
