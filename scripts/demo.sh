#!/usr/bin/env bash
# Demo holatni tiklaydi (hamkor ulanishlari va hisoblar saqlanadi) va hujjatdagi demo bronni yuboradi:
# Farg'ona, 16-17 dekabr, 180 xona (110+45+25), 20+4 stend, transfer. Hamkorlarga Telegram xabari boradi.
# ADMINISTRATOR hisobi kerak:  KARVON_ADMIN_EMAIL=... KARVON_ADMIN_PASSWORD=... ./scripts/demo.sh
set -euo pipefail
API=${API:-http://localhost:8000}
: "${KARVON_ADMIN_EMAIL:?KARVON_ADMIN_EMAIL kerak (administrator email). Hisob yo'q bo'lsa: README -> 'Kirish, rollar va xavfsizlik'}"
: "${KARVON_ADMIN_PASSWORD:?KARVON_ADMIN_PASSWORD kerak}"
JAR=$(mktemp); trap 'rm -f "$JAR"' EXIT
H=(-H 'content-type: application/json' -H 'x-karvon-csrf: 1')
python3 - "$KARVON_ADMIN_EMAIL" "$KARVON_ADMIN_PASSWORD" > "$JAR.body" <<'PY'
import json, sys; print(json.dumps({"email": sys.argv[1], "password": sys.argv[2]}))
PY
curl -sf -c "$JAR" "${H[@]}" -X POST "$API/api/auth/login" -d @"$JAR.body" >/dev/null || { rm -f "$JAR.body"; echo "kirish muvaffaqiyatsiz (email/parol yoki administrator emas)"; exit 1; }
rm -f "$JAR.body"
curl -sf -b "$JAR" "${H[@]}" -X POST "$API/api/demo/reset" >/dev/null && echo "demo holat tiklandi"
curl -sf -b "$JAR" "${H[@]}" -X POST "$API/api/bookings" -d '{"venue_id":"v-far-1","org_name":"Silk Road Consulting Group MChJ","org_inn":"309482715","start_day":16,"duration_days":2,"addon_ids":["a-far-travel"],"room_block_override":180,"expo_config":{"std_booths_3x3":20,"vip_booths_6x3":4,"setup_days":1}}' \
 | python3 -c "import sys,json; d=json.load(sys.stdin); print('bron', d['id'], d['status'], '|', len(d['dispatches']), 'ta hamkorga yuborildi | jami', f\"{d['total_price']:,}\".replace(',',' '), 'so\'m (QQS bilan, taxminiy)')"
