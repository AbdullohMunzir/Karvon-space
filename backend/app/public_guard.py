"""Ommaviy (internetdan kelgan) so'rovlar uchun yo'l ruxsat ro'yxati.

Autentifikatsiyasiz tashkilotchi endpoint'lari (GET /api/bookings: mijoz STIR/summa/komissiya, POST /api/demo/reset,
/docs) internetga chiqmasligi shart. So'rov "ommaviy" hisoblanadi, agar:
  - Host localhost/127.0.0.1/::1 va TRUSTED_HOSTS (lokal tarmoq IP'si) dan biri EMAS, yoki
  - proksi/tunnel sarlavhalari bor (cf-connecting-ip, x-forwarded-for).
Ommaviy so'rovga faqat: /api/partner/*, /api/ws/updates, /api/health va /api/dan tashqari (Mini App statik fayllari).
Sof ASGI middleware: HTTP ham, WebSocket ham.
"""
import json

from .config import settings

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "[::1]"}
ALLOWED = ("/api/partner/", "/api/ws/updates", "/api/health")
BLOCKED_NON_API = ("/docs", "/redoc", "/openapi.json")


def is_public(headers: dict[bytes, bytes]) -> bool:
    host = headers.get(b"host", b"").decode("latin-1").strip().lower()
    host = host.rsplit(":", 1)[0] if not host.startswith("[") else host.split("]")[0] + "]"
    if b"cf-connecting-ip" in headers or b"x-forwarded-for" in headers:
        return True   # tunnel/proksi orqali kelgan har doim ommaviy (Host soxtalashtirilgan bo'lsa ham)
    return host not in LOCAL_HOSTS and host not in settings.trusted_host_set


def path_allowed(path: str) -> bool:
    if any(path == a or path.startswith(a) for a in ALLOWED):
        return True
    return not path.startswith("/api") and path not in BLOCKED_NON_API


class PublicGuard:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket") and settings.public_allowlist_enabled:
            headers = dict(scope.get("headers") or [])
            if is_public(headers) and not path_allowed(scope["path"]):
                if scope["type"] == "websocket":
                    return await send({"type": "websocket.close", "code": 1008})
                body = json.dumps({"error": {"code": "NOT_FOUND", "message": "Sahifa topilmadi."}}).encode()
                await send({"type": "http.response.start", "status": 404,
                            "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
                return await send({"type": "http.response.body", "body": body})
        await self.app(scope, receive, send)
