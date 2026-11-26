"""Xavfsiz media yuklash va saqlash dvigateli (zal rasmlari, PDF sxemalar).

Xavfsizlik:
- Magic bytes tekshiruvi (JPEG, PNG, WEBP, PDF) — soxta kengaytmali HTML/JS/skript fayllar rad etiladi (422).
- Qat'iy o'lcham cheklovi (`settings.media_max_bytes`, sukut bo'yicha 10 MB -> 413).
- UUID fayl nomi va `resolve()` tekshiruvi — path traversal hujumlaridan 100% himoya.
"""
import uuid
from pathlib import Path

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .. import models as m
from ..config import settings
from ..errors import AppError
from . import audit_svc

ALLOWED_MAGIC: dict[str, tuple[str, str]] = {
    "image/jpeg": (".jpg", "jpeg"),
    "image/png": (".png", "png"),
    "image/webp": (".webp", "webp"),
    "application/pdf": (".pdf", "pdf"),
}


def _detect_magic(data: bytes) -> str | None:
    if len(data) >= 3 and data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if len(data) >= 8 and data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if len(data) >= 5 and data[:5] == b"%PDF-":
        return "application/pdf"
    return None


def storage_root() -> Path:
    root = Path(settings.media_storage_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def _media_out(row: m.VenueMedia) -> dict:
    return dict(
        id=row.id,
        venue_id=row.venue_id,
        kind=row.kind,
        title=row.title,
        url=row.url,
        content_type=row.content_type,
        size_bytes=row.size_bytes,
        sort_order=row.sort_order,
        is_cover=bool(row.is_cover),
        created_at=row.created_at,
    )


def save_venue_media(
    db: Session,
    venue_id: str,
    *,
    data: bytes,
    declared_content_type: str | None,
    kind: str = "photo",
    title: str = "",
    is_cover: bool = False,
) -> dict:
    if db.get(m.Venue, venue_id) is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi.")
    if kind not in ("photo", "floorplan", "brochure"):
        raise AppError(422, "VALIDATION_ERROR", "Media turi 'photo', 'floorplan' yoki 'brochure' bo‘lishi kerak.")
    if not data:
        raise AppError(422, "EMPTY_FILE", "Bo‘sh fayl yuklab bo‘lmaydi.")
    if len(data) > settings.media_max_bytes:
        raise AppError(413, "FILE_TOO_LARGE", f"Fayl hajmi {settings.media_max_bytes // (1024 * 1024)} MB dan oshmasligi kerak.")

    detected = _detect_magic(data)
    if detected is None or detected not in ALLOWED_MAGIC:
        raise AppError(422, "UNSUPPORTED_MEDIA", "Faqat haqiqiy JPEG, PNG, WEBP rasmlar yoki PDF hujjat qabul qilinadi.")
    if kind == "photo" and detected == "application/pdf":
        raise AppError(422, "UNSUPPORTED_MEDIA", "Rasm (photo) uchun PDF emas, JPEG/PNG/WEBP yuklang.")

    ext, _ = ALLOWED_MAGIC[detected]
    safe_venue = "".join(ch for ch in venue_id if ch.isalnum() or ch in ("-", "_"))
    file_key = f"{safe_venue}/{uuid.uuid4().hex}{ext}"

    root = storage_root()
    dest = (root / file_key).resolve()
    if not str(dest).startswith(str(root)):
        raise AppError(400, "INVALID_PATH", "Fayl manzili noto‘g‘ri.")
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)

    if is_cover:
        db.execute(update(m.VenueMedia).where(m.VenueMedia.venue_id == venue_id).values(is_cover=0))

    row = m.VenueMedia(
        venue_id=venue_id,
        kind=kind,
        title=title.strip()[:160],
        file_key=file_key,
        url=f"/media/{file_key}",
        content_type=detected,
        size_bytes=len(data),
        sort_order=0,
        is_cover=int(bool(is_cover)),
        created_at=audit_svc.utc_now(),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _media_out(row)


def list_venue_media(db: Session, venue_id: str) -> list[dict]:
    if db.get(m.Venue, venue_id) is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi.")
    rows = db.scalars(
        select(m.VenueMedia)
        .where(m.VenueMedia.venue_id == venue_id)
        .order_by(m.VenueMedia.is_cover.desc(), m.VenueMedia.sort_order, m.VenueMedia.id)
    )
    return [_media_out(r) for r in rows]


def delete_venue_media(db: Session, venue_id: str, media_id: int) -> None:
    row = db.scalar(
        select(m.VenueMedia).where(m.VenueMedia.id == media_id, m.VenueMedia.venue_id == venue_id)
    )
    if row is None:
        raise AppError(404, "MEDIA_NOT_FOUND", "Media fayl topilmadi.")
    root = storage_root()
    path = (root / row.file_key).resolve()
    db.delete(row)
    db.commit()
    if str(path).startswith(str(root)) and path.exists():
        path.unlink(missing_ok=True)
