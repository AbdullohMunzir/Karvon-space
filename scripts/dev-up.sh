#!/usr/bin/env bash
# KARVON: hammasini bitta buyruq bilan ishga tushirish.
#   ./scripts/dev-up.sh           -> baza + backend(bot) + ikkala ilova, FAQAT shu kompyuterdan:  http://localhost:8000
#   LAN=1 ./scripts/dev-up.sh     -> shu Wi-Fi/LAN'dagi boshqa qurilmalardan ham:               http://<LAN-IP>:8000
#   TUNNEL=1 ./scripts/dev-up.sh  -> + HTTPS tunnel (Telegram ichida Mini App uchun; internetga FAQAT Mini App yo'llari ochiladi)
# Birlashtirish mumkin: LAN=1 TUNNEL=1 ./scripts/dev-up.sh
#   DEV_FRONTEND=1 -> tashkilotchi ilovasini Vite dev serverda ham ishga tushiradi (5173, HMR)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; RUN="$ROOT/.run"; mkdir -p "$RUN"
cd "$ROOT"
[ -f .env ] || { echo ".env topilmadi: cp .env.example .env va TELEGRAM_BOT_TOKEN ni yozing"; exit 1; }

setenv() {  # setenv KEY VALUE  (.env ni yangilaydi; qiymat ekranga chiqarilmaydi)
  python3 - "$1" "$2" <<'PY'
import re, sys
k, v = sys.argv[1], sys.argv[2]; s = open(".env").read()
s = re.sub(rf"^{k}=.*$", f"{k}={v}", s, flags=re.M) if re.search(rf"^{k}=", s, flags=re.M) else s.rstrip("\n") + f"\n{k}={v}\n"
open(".env", "w").write(s)
PY
}

detect_lan_ip() {  # podman/docker/virt interfeyslarisiz, birinchi global IPv4
  ip -4 -o addr show scope global 2>/dev/null | awk '$2 !~ /^(podman|docker|cni|veth|br-|virbr|lo)/ {print $4}' | cut -d/ -f1 | head -1
}

echo "[1/6] PostgreSQL"
if ! podman ps --format '{{.Names}}' | grep -qx karvon-pg; then
  podman start karvon-pg >/dev/null 2>&1 || podman run -d --name karvon-pg -e POSTGRES_USER=karvon -e POSTGRES_PASSWORD=karvon_dev \
    -e POSTGRES_DB=karvon -p 127.0.0.1:5432:5432 -v karvon-pgdata:/var/lib/postgresql/data docker.io/library/postgres:16 >/dev/null
fi
for i in $(seq 1 30); do podman exec karvon-pg pg_isready -U karvon >/dev/null 2>&1 && break; sleep 1; done

echo "[2/6] Backend muhiti"
cd backend
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt >/dev/null 2>&1
python3 - <<'PY'
import re, secrets
s = open("../.env").read()
m = re.search(r"^AUTH_SECRET=(.*)$", s, flags=re.M)
if not m or len(m.group(1).strip()) < 32:
    key = secrets.token_urlsafe(48)
    s = re.sub(r"^AUTH_SECRET=.*\n?", "", s, flags=re.M).rstrip("\n") + f"\nAUTH_SECRET={key}\n"
    open("../.env", "w").write(s)
    print("  AUTH_SECRET yaratildi (.env)")
PY
.venv/bin/python -m app.seed > "$RUN/seed.log" 2>&1 || { cat "$RUN/seed.log"; exit 1; }
head -3 "$RUN/seed.log" | sed 's/^/  /'
cd ..

BIND=127.0.0.1; LAN_IP=""
if [ "${LAN:-0}" = "1" ]; then
  LAN_IP=$(detect_lan_ip)
  [ -n "$LAN_IP" ] || { echo "LAN IP topilmadi: Wi-Fi/LAN ga ulanganingizni tekshiring"; exit 1; }
  BIND=0.0.0.0
  setenv TRUSTED_HOSTS "$LAN_IP"
  setenv MINIAPP_DEV_AUTH false          # tarmoqqa ochilganda dev kirish (har kim hamkor bo'la oladi) o'chiriladi
  setenv FRONTEND_ORIGIN "http://localhost:8000,http://127.0.0.1:8000,http://$LAN_IP:8000,http://localhost:5173,http://127.0.0.1:5173"
else
  setenv TRUSTED_HOSTS ""
fi

echo "[3/6] Ilovalar build (bitta manzil: API bilan bir origin)"
(cd miniapp && { [ -d node_modules ] || npm install --silent; } && VITE_API_URL= npm run build --silent >/dev/null)
(cd frontend && { [ -d node_modules ] || npm install --silent; } && VITE_API_URL= npm run build --silent >/dev/null)

TUNNEL_URL=""
if [ "${TUNNEL:-0}" = "1" ]; then
  echo "[4/6] Tunnel (cloudflared)"
  command -v cloudflared >/dev/null || { echo "cloudflared o'rnatilmagan: README.md ga qarang"; exit 1; }
  if [ -f "$RUN/tunnel.pid" ] && kill -0 "$(cat "$RUN/tunnel.pid")" 2>/dev/null && grep -qE 'https://[a-z0-9-]+\.trycloudflare\.com' "$RUN/tunnel.log"; then
    echo "  mavjud tunnel qayta ishlatiladi (manzil o'zgarmaydi)"
  else
    pkill -f "cloudflared tunnel --no-autoupdate --url http://localhost:8000" 2>/dev/null || true
    : > "$RUN/tunnel.log"
    setsid nohup cloudflared tunnel --no-autoupdate --url http://localhost:8000 > "$RUN/tunnel.log" 2>&1 &
    echo $! > "$RUN/tunnel.pid"
  fi
  for i in $(seq 1 40); do
    TUNNEL_URL=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$RUN/tunnel.log" | head -1 || true)
    [ -n "$TUNNEL_URL" ] && break; sleep 1
  done
  [ -n "$TUNNEL_URL" ] || { echo "tunnel manzili olinmadi: $RUN/tunnel.log"; exit 1; }
  setenv MINIAPP_URL "$TUNNEL_URL/tg/"
  ORIGINS=$(grep ^FRONTEND_ORIGIN= .env | cut -d= -f2-)
  case "$ORIGINS" in *"$TUNNEL_URL"*) ;; *) setenv FRONTEND_ORIGIN "${ORIGINS:-http://localhost:8000},$TUNNEL_URL";; esac
  echo "  Mini App manzili: $TUNNEL_URL/tg/"
else
  echo "[4/6] Tunnel o'tkazib yuborildi (TUNNEL=1 bilan yoqiladi)"
fi

echo "[5/6] Backend (bot bilan), tinglash: $BIND:8000"
OLD=$(ss -ltnp 2>/dev/null | grep ':8000 ' | grep -oE 'pid=[0-9]+' | head -1 | cut -d= -f2 || true)
[ -n "$OLD" ] && { echo "  8000-portdagi eski jarayon to'xtatildi (pid $OLD)"; kill "$OLD"; sleep 2; }
(cd backend && setsid nohup .venv/bin/uvicorn app.main:app --host "$BIND" --port 8000 > "$RUN/backend.log" 2>&1 & echo $! > "$RUN/backend.pid")
for i in $(seq 1 40); do curl -sf localhost:8000/api/health >/dev/null 2>&1 && break; sleep 1; done
ss -ltnp 2>/dev/null | grep ':8000 ' | grep -oE 'pid=[0-9]+' | head -1 | cut -d= -f2 > "$RUN/backend.pid"
echo "  $(curl -s localhost:8000/api/health)"

if [ "${DEV_FRONTEND:-0}" = "1" ]; then
  echo "[6/6] Tashkilotchi ilovasi (Vite dev, 5173)"
  [ -f frontend/.env.local ] || printf 'VITE_API_URL=http://localhost:8000\n' > frontend/.env.local
  if curl -sf localhost:5173 >/dev/null 2>&1; then echo "  5173 band: mavjud server ishlatiladi"; else
    (cd frontend && setsid nohup npm run dev > "$RUN/frontend.log" 2>&1 & echo $! > "$RUN/frontend.pid")
    for i in $(seq 1 25); do curl -sf localhost:5173 >/dev/null 2>&1 && break; sleep 1; done
  fi
else
  echo "[6/6] Dev server o'tkazib yuborildi (DEV_FRONTEND=1 bilan yoqiladi)"
fi

echo
echo "================ TAYYOR ================"
echo "Shu kompyuterda:        http://localhost:8000"
[ -n "$LAN_IP" ] && echo "Lokal tarmoqda (LAN):   http://$LAN_IP:8000     <- telefon/noutbukda shuni oching (bir xil Wi-Fi)"
[ -n "$TUNNEL_URL" ] && echo "Telegram Mini App:      $TUNNEL_URL/tg/   (botda 'Ilovada ochish')"
echo "Swagger (faqat shu kompyuter): http://localhost:8000/docs"
[ -n "$LAN_IP" ] && echo "DIQQAT: LAN'da HTTP ishlatiladi: parollar tarmoqda shifrlanmagan. Faqat ishonchli Wi-Fi'da foydalaning."
echo "Loglar: $RUN/backend.log   To'xtatish: ./scripts/dev-down.sh"
