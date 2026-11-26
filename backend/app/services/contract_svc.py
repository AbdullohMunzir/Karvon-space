"""Didox / E-IMZO hujjatlari va A4 chop etiladigan B2B komissiya shartnomasi dvigateli."""
import html
import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m
from ..config import settings
from ..errors import AppError
from .pricing import TAX_NOTE

OPERATOR_NAME = "«KARVON MICE PLATFORM» MChJ"
OPERATOR_INN = "310482901"
OPERATOR_ADDRESS = "Toshkent sh., Shayxontohur tumani, Islom Karimov ko‘chasi, 49"
CONTRACT_DISCLAIMER = (
    "Ushbu hujjat Didox / E-IMZO tizimiga yuklash uchun shakllantirilgan loyiha shartnoma. "
    "Rasmiy yuridik kuch elektron raqamli imzo (E-IMZO) qo‘yilgach yuzaga keladi."
)


def _fmt_uzs(amount: int) -> str:
    return f"{int(amount):,}".replace(",", " ") + " so‘m"


def _visible_bookings_query(user: m.User):
    if user.role == "admin":
        return select(m.Booking)
    return select(m.Booking).where(m.Booking.user_id == user.id)


def list_documents(db: Session, user: m.User) -> dict:
    bookings = sorted(
        db.scalars(_visible_bookings_query(user)),
        key=lambda b: int(b.id.rsplit("-", 1)[1]) if "-" in b.id and b.id.rsplit("-", 1)[1].isdigit() else 0,
        reverse=True,
    )
    venues = {v.id: v for v in db.scalars(select(m.Venue))}
    items = []
    for b in bookings:
        v = venues.get(b.venue_id) if b.venue_id else None
        venue_label = v.name if v else ("Ko‘p shaharlik korporativ marshrut" if b.is_route else "-")
        items.append(
            {
                "booking_id": b.id,
                "contract_no": f"SH-{b.id}",
                "event_title": b.event_title or venue_label,
                "venue_name": venue_label,
                "org_name": b.org_name,
                "org_inn": b.org_inn,
                "date_start": b.date_start,
                "duration_days": b.duration_days,
                "subtotal": b.subtotal,
                "vat_amount": b.vat_amount,
                "total_price": b.total_price,
                "platform_commission": b.platform_commission if user.role == "admin" else None,
                "contract_hash": b.contract_hash,
                "booking_status": b.status,
                "ready_for_eimzo": b.status == "approved",
                "created_at": b.created_at,
            }
        )
    return {"items": items}


def build_contract_data(db: Session, booking_id: str, user: m.User) -> dict:
    b = db.scalar(_visible_bookings_query(user).where(m.Booking.id == booking_id))
    if b is None:
        raise AppError(404, "BOOKING_NOT_FOUND", "Shartnoma uchun bron topilmadi.")

    dispatches = list(
        db.scalars(
            select(m.BookingDispatch)
            .where(m.BookingDispatch.booking_id == b.id, m.BookingDispatch.status != "reassigned")
            .order_by(m.BookingDispatch.id)
        )
    )
    venue = db.get(m.Venue, b.venue_id) if b.venue_id else None
    route_stops = json.loads(b.route_stops_json) if b.route_stops_json else None

    return {
        "contract_no": f"SH-{b.id}",
        "booking_id": b.id,
        "booking_status": b.status,
        "ready_for_eimzo": b.status == "approved",
        "created_at": b.created_at,
        "event_title": b.event_title or (venue.name if venue else "Korporativ biznes tadbir"),
        "venue_name": venue.name if venue else ("Ko‘p shaharlik marshrut" if b.is_route else "-"),
        "date_start": b.date_start,
        "duration_days": b.duration_days,
        "time_slot": getattr(b, "time_slot", None),
        "with_host": bool(getattr(b, "with_host", 0)),
        "setup_days": b.setup_days,
        "is_route": bool(b.is_route),
        "route_stops": route_stops,
        "buyer": {"org_name": b.org_name, "org_inn": b.org_inn},
        "operator": {"org_name": OPERATOR_NAME, "org_inn": OPERATOR_INN, "address": OPERATOR_ADDRESS},
        "line_items": [
            {
                "dispatch_id": d.id,
                "vendor_type": d.vendor_type,
                "vendor_name": d.vendor_name,
                "summary": d.payload_summary,
                "amount": d.amount,
                "status": d.status,
            }
            for d in dispatches
        ],
        "financials": {
            "currency": "UZS",
            "subtotal": b.subtotal,
            "vat_rate": 0.12,
            "vat_amount": b.vat_amount,
            "total_price": b.total_price,
            "platform_commission": b.platform_commission if user.role == "admin" else None,
            "commission_note": (
                "Pilot davri komissiyasi 0% (platforma daromadi hamkorlarning Top-joylashuv reklama obunasidan shakllanadi; keyingi bosqichda 2%–3%)."
                if settings.platform_commission_rate == 0
                else f"Vositachilik komissiyasi ({round(settings.platform_commission_rate * 100, 1):g}%) hamkorlardan ushlab qolinadi va mijoz to‘loviga qo‘shilmaydi."
            ),
            "tax_note": TAX_NOTE,
        },
        "integrity": {"contract_hash": b.contract_hash, "disclaimer": CONTRACT_DISCLAIMER},
    }


def render_contract_html(data: dict) -> str:
    """A4 PDF chop etishga tayyor, tashqi kutubxonasiz HTML shartnoma."""
    e = html.escape
    rows_html = []
    for idx, item in enumerate(data["line_items"], start=1):
        rows_html.append(
            f"<tr>"
            f"<td class='num'>{idx}</td>"
            f"<td><strong>{e(item['vendor_name'])}</strong><div class='sub'>{e(item['summary'])}</div></td>"
            f"<td class='right tnum'>{e(_fmt_uzs(item['amount']))}</td>"
            f"</tr>"
        )
    fin = data["financials"]
    status_uz = {
        "approved": "TASDIQLANGAN · E-IMZO IMZOGA TAYYOR",
        "partial": "QISMAN TASDIQLANGAN",
        "pending": "HAMKORLAR TASDIG‘I KUTILMOQDA",
        "rejected": "RAD ETILGAN",
        "cancelled": "BEKOR QILINGAN",
        "expired": "MUDDATI TUGAGAN",
    }.get(data["booking_status"], data["booking_status"].upper())

    slot_note = f", {e(data['time_slot'])}" if data.get("time_slot") else ""
    host_note = " · Host hamrohligi bilan" if data.get("with_host") else ""
    return f"""<!doctype html>
<html lang="uz">
<head>
  <meta charset="utf-8" />
  <title>KARVON Shartnoma {e(data['contract_no'])}</title>
  <style>
    @page {{ size: A4; margin: 16mm; }}
    body {{ font-family: -apple-system, BlinkMacSystemFont, 'IBM Plex Sans', 'Segoe UI', sans-serif; color: #2D140E; background: #FAF7F2; margin: 0; padding: 24px; line-height: 1.5; font-size: 13px; }}
    .sheet {{ max-width: 780px; margin: 0 auto; background: #FFFFFF; border: 1px solid rgba(69,25,20,0.14); border-radius: 14px; padding: 30px 34px; }}
    .top {{ display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #2D140E; padding-bottom: 14px; margin-bottom: 18px; }}
    .brand {{ font-weight: 800; font-size: 18px; letter-spacing: 1.2px; color: #451914; }}
    .eyebrow {{ font-size: 10px; text-transform: uppercase; letter-spacing: 0.7px; color: #C64320; font-weight: 700; }}
    .pill {{ display: inline-block; padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; background: #F2ECE1; color: #2D140E; }}
    .parties {{ display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 18px; }}
    .box {{ background: #FAF7F2; border: 1px solid rgba(69,25,20,0.1); border-radius: 10px; padding: 12px 14px; }}
    .lbl {{ font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; color: #6B584C; font-weight: 700; }}
    table {{ width: 100%; border-collapse: collapse; margin: 14px 0 18px; }}
    th {{ text-align: left; font-size: 11px; text-transform: uppercase; color: #6B584C; background: #F2ECE1; padding: 9px 11px; border-bottom: 1px solid rgba(69,25,20,0.15); }}
    td {{ padding: 10px 11px; border-bottom: 1px solid rgba(69,25,20,0.1); vertical-align: top; }}
    .sub {{ font-size: 11.5px; color: #6B584C; margin-top: 2px; }}
    .num {{ width: 32px; color: #6B584C; }}
    .right {{ text-align: right; white-space: nowrap; }}
    .tnum {{ font-variant-numeric: tabular-nums; font-weight: 600; }}
    .totals {{ background: #FAF7F2; border: 1px solid rgba(69,25,20,0.12); border-radius: 10px; padding: 14px 16px; }}
    .tot-row {{ display: flex; justify-content: space-between; padding: 4px 0; }}
    .tot-grand {{ border-top: 1px solid rgba(69,25,20,0.2); margin-top: 6px; padding-top: 8px; font-size: 16px; font-weight: 800; }}
    .meta {{ margin-top: 14px; font-size: 11px; color: #6B584C; word-break: break-all; }}
    .sigs {{ display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 26px; padding-top: 16px; border-top: 1px dashed rgba(69,25,20,0.2); }}
    .sig-line {{ margin-top: 28px; border-bottom: 1px solid #2D140E; }}
    @media print {{ body {{ background: #FFFFFF; padding: 0; }} .sheet {{ border: none; padding: 0; }} }}
  </style>
</head>
<body>
  <div class="sheet">
    <div class="top">
      <div>
        <div class="brand">KARVON</div>
        <div class="eyebrow">Didox / E-IMZO Yagona B2B Komissiya Shartnomasi</div>
        <h1 style="margin:6px 0 2px;font-size:20px;">Shartnoma № {e(data['contract_no'])}</h1>
        <div style="color:#6B584C;">{e(data['event_title'])} · {e(data['date_start'])} ({data['duration_days']} kun{slot_note}){host_note}</div>
      </div>
      <div style="text-align:right;">
        <span class="pill">{e(status_uz)}</span>
        <div style="font-size:11px;color:#6B584C;margin-top:6px;">Sana: {e(data['created_at'])}</div>
      </div>
    </div>

    <div class="parties">
      <div class="box">
        <div class="lbl">Buyurtmachi (Mijoz)</div>
        <div style="font-weight:700;margin-top:4px;">{e(data['buyer']['org_name'])}</div>
        <div style="font-family:monospace;color:#6B584C;">STIR: {e(data['buyer']['org_inn'])}</div>
      </div>
      <div class="box">
        <div class="lbl">Yagona Operator (Vositachi)</div>
        <div style="font-weight:700;margin-top:4px;">{e(data['operator']['org_name'])}</div>
        <div style="font-family:monospace;color:#6B584C;">STIR: {e(data['operator']['org_inn'])}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr><th>#</th><th>Ijrochi va xizmat tafsiloti</th><th class="right">Qiymat (QQSsiz)</th></tr>
      </thead>
      <tbody>
        {"".join(rows_html)}
      </tbody>
    </table>

    <div class="totals">
      <div class="tot-row"><span>Xizmatlar qiymati (QQSsiz):</span><span class="tnum">{e(_fmt_uzs(fin['subtotal']))}</span></div>
      <div class="tot-row"><span>QQS (12% · Didox EHF):</span><span class="tnum">{e(_fmt_uzs(fin['vat_amount']))}</span></div>
      <div class="tot-row tot-grand"><span>Jami to‘lov (QQS bilan):</span><span class="tnum">{e(_fmt_uzs(fin['total_price']))}</span></div>
      <div style="font-size:11.5px;color:#6B584C;margin-top:8px;">{e(fin['commission_note'])}</div>
    </div>

    <div class="meta">
      <strong>Hujjat yaxlitligi xeshi (SHA-256):</strong> <code>{e(data['integrity']['contract_hash'])}</code><br/>
      {e(data['integrity']['disclaimer'])}
    </div>

    <div class="sigs">
      <div><div class="lbl">Buyurtmachi imzosi / E-IMZO</div><div class="sig-line"></div></div>
      <div><div class="lbl">KARVON Operator imzosi / E-IMZO</div><div class="sig-line"></div></div>
    </div>
  </div>
</body>
</html>"""
