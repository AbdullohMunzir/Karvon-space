"""AI Brief Parser: erkin matn -> tuzilgan parametrlar.

QOIDALAR (loyiha tamoyili): AI faqat matndan talablarni ajratadi. Narx, bo'sh sana, kW, xona narxi YO'Q.
Matnda aytilmagan qiymat `null`: to'qima standart qiymat qo'yilmaydi (hujjatdagi start_day=15 / default shaharlar
qoidasidan ongli farq), yetishmaydigan maydonlar `missing_fields` da.
LLM javobiga ISHONILMAYDI: qat'iy tekshiruvdan o'tadi; tekshiruvdan o'tmasa yoki 5 soniyada javob bermasa,
deterministik regex parser ishlaydi: endpoint hech qachon 500 bermaydi.
Foydalanuvchi matni LLM uchun MA'LUMOT, ko'rsatma emas (prompt injection): chiqish sxemadan tashqariga chiqolmaydi.
"""
import asyncio
import logging
import re

from ..config import settings
from . import llm

log = logging.getLogger("karvon.ai")

FORMATS = ("Konferensiya & Forum", "Ko‘rgazma & Ekspo", "Korporativ Sayohat & Retret")
REQUIRED = ("regions", "start_day", "duration_days", "delegates", "event_format")
LIMITS = dict(start_day=(1, 31), duration_days=(1, 14), delegates=(1, 100_000), rooms_needed=(0, 5000),
              std_booths_3x3=(0, 2000), vip_booths_6x3=(0, 2000))

# (hudud kaliti, kalitlar: apostrofsiz kichik harfli o'zaklar). Birinchi: aniqroq (viloyat) keyin shahar.
REGION_STEMS = [
    ("toshkent", ["toshkent viloyat", "tashkent region", "tashkentskaya oblast", "ташкентская област", "amirsoy", "chorvoq",
                  "charvak", "bostonliq", "chimyon", "chimgan"]),
    ("toshkent_city", ["caex", "ozekspomarkaz", "tashkent city", "toshkent", "tashkent", "ташкент"]),
    ("samarqand", ["samarqand", "samarkand", "самарканд"]),
    ("buxoro", ["buxoro", "bukhara", "бухар"]),
    ("fargona", ["fargona", "fergana", "ферган", "qoqon", "kokand"]),
    ("andijon", ["andijon", "andijan", "андижан"]),
    ("namangan", ["namangan", "наманган"]),
    ("jizzax", ["zomin", "zaamin", "jizzax", "jizzakh", "джизак", "джиззак"]),
    ("xorazm", ["xiva", "khiva", "urganch", "xorazm", "хив", "хорезм"]),
    ("navoiy", ["navoiy", "navoi", "zarafshon", "навои"]),
    ("qashqadaryo", ["qarshi", "qashqadaryo", "карши", "кашкадарь"]),
    ("surxondaryo", ["termiz", "surxondaryo", "термез", "сурхандарь"]),
    ("qoraqalpogiston", ["nukus", "qoraqalpogiston", "qoraqalpoq", "нукус", "каракалпак"]),
    ("sirdaryo", ["guliston", "sirdaryo", "гулистан", "сырдарь"]),
]
NUM_WORDS = {"bir": 1, "ikki": 2, "uch": 3, "tort": 4, "besh": 5, "olti": 6, "yetti": 7, "sakkiz": 8, "toqqiz": 9, "on": 10,
             "один": 1, "два": 2, "три": 3, "четыре": 4, "пять": 5, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5}
OTHER_MONTHS = ("yanvar", "fevral", "mart", "aprel", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "январ", "феврал",
                "март", "апрел", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "january", "february", "march", "april",
                "june", "july", "august", "september", "october", "november")
DEC = r"(?:dekabr\w*|dek\b|декабр\w*|december|dec\b)"
NUM = r"(\d{1,2}|" + "|".join(NUM_WORDS) + r")"


def norm(text: str) -> str:
    t = text.lower().replace("ё", "е")
    return re.sub(r"[’‘ʻʼ`´']", "", t)


def _num(tok: str) -> int:
    return int(tok) if tok.isdigit() else NUM_WORDS[tok]


def _regions(t: str) -> list[str]:
    hits: list[tuple[int, str]] = []
    masked = t
    for key, stems in REGION_STEMS:
        for stem in sorted(stems, key=len, reverse=True):
            for mt in re.finditer(r"(?<![a-zа-я0-9])" + re.escape(stem), masked):
                hits.append((mt.start(), key))
                masked = masked[:mt.start()] + " " * (mt.end() - mt.start()) + masked[mt.end():]
    found = list(dict.fromkeys(k for _, k in sorted(hits)))
    origin = re.search(r"(?:toshkent|tashkent)dan|из ташкент|from tashkent|ташкентдан", t)
    if origin and len(found) > 1 and "toshkent_city" in found:
        found.remove("toshkent_city")  # "Toshkentdan boshlab ..." boshlanish nuqtasi, bekat emas
    return found


def _first_int(pattern: str, t: str) -> int | None:
    mt = re.search(pattern, t)
    return int(mt.group(1)) if mt else None


def regex_parse(text: str, venue_ids: set[str]) -> tuple[dict, list[str]]:
    t, warnings = norm(text), []
    out: dict = {"regions": _regions(t), "preferred_venue_id": None}
    if re.search(r"caex", t):
        out["preferred_venue_id"] = "v-tsh-1"
    elif re.search(r"tashkent city|hilton", t):
        out["preferred_venue_id"] = "v-tsh-5"
    if out["preferred_venue_id"] not in venue_ids:
        out["preferred_venue_id"] = None

    day = (_first_int(r"(?<!\d)(\d{1,2})(?!\d)\s*(?:-?\s*(?:st|nd|rd|th))?\s*-?\s*(?:of\s+)?" + DEC, t)
           or _first_int(DEC + r"\s*(?:ning)?\s*(?<!\d)(\d{1,2})(?!\d)", t))
    if day is None and re.search(r"(?<!\d)\d{1,2}(?!\d)\s*-?\s*(?:" + "|".join(OTHER_MONTHS) + ")", t):
        warnings.append("Faqat dekabr oyi qo‘llab-quvvatlanadi: sana olinmadi.")
    out["start_day"] = day

    # "20 kuni" (sana: dekabrning 20 kuni) muddat EMAS: bo'sh "kun" faqat so'z oxirida (kuni, kunlari ga mos kelmaydi)
    mt = re.search(NUM + r"\s*-?\s*(?:kunlik|kunga|kunda|kun\b|days?\b|дня|дней|день|суток)", t)
    out["duration_days"] = _num(mt.group(1)) if mt else None
    out["delegates"] = _first_int(
        r"(?<![\d])(\d+)\s*(?:ta\s*)?(?:kishi\w*|odam\w*|delegat\w*|ishtirokchi\w*|mehmon(?!xona)\w*|persons?\b|people|delegates?|guests?|attendees?|participants?|человек\w*|участник\w*|гост\w*)", t)
    out["rooms_needed"] = _first_int(
        r"(?<![\d])(\d+)\s*(?:ta\s*)?(?:mehmonxona\w*|xona\w*|rooms?\b|номер\w*|комнат\w*)", t)

    vip = _first_int(r"(?<![\d])(\d+)\s*(?:ta\s*)?vip\s*(?:stend\w*|stand\w*|booth\w*|стенд\w*)", t)
    rest = re.sub(r"(?<![\d])\d+\s*(?:ta\s*)?vip\s*(?:stend\w*|stand\w*|booth\w*|стенд\w*)", " ", t)
    out["std_booths_3x3"] = _first_int(r"(?<![\d])(\d+)\s*(?:ta\s*)?(?:3\s*[x×х]\s*3\s*(?:m\s*)?)?(?:stend\w*|stand\w*|booths?\b|стенд\w*)", rest)
    out["vip_booths_6x3"] = vip

    if re.search(r"ekspo|expo|stend|korgazma|caex|выставк|exhibition|booth", t):
        out["event_format"] = FORMATS[1]
    elif re.search(r"retret|retreat|zomin|amirsoy|chorvoq|jamoa|sayohat|timbilding|team.?building|ретрит", t):
        out["event_format"] = FORMATS[2]
    elif re.search(r"forum|konferensiya|conference|summit|sammit|kongress|congress|конференц|форум|seminar", t):
        out["event_format"] = FORMATS[0]
    else:
        out["event_format"] = None
    out["needs_transfer"] = bool(re.search(r"transfer|avtobus|transport|shuttle|трансфер|автобус", t))
    out["needs_catering"] = bool(re.search(r"kofe|coffee|keytering|catering|ovqat|tushlik|кофе|кейтеринг|обед", t))
    out["needs_translation"] = bool(re.search(r"tarjima|tarjimon|translat|interpret|перевод", t))
    return out, warnings


def sanitize(raw: dict, region_keys: set[str], venue_ids: set[str]) -> tuple[dict, list[str]]:
    """Tashqi (LLM) javobni qat'iy tekshiradi. Noto'g'ri bo'lsa ValueError: chaqiruvchi regex'ga o'tadi."""
    if not isinstance(raw, dict):
        raise ValueError("object emas")
    out, warnings = {}, []
    regions = raw.get("regions") or []
    if not isinstance(regions, list) or any(not isinstance(r, str) or r not in region_keys for r in regions):
        raise ValueError("noma'lum hudud")
    out["regions"] = list(dict.fromkeys(regions))
    for key, (lo, hi) in LIMITS.items():
        v = raw.get(key)
        if v is None:
            out[key] = None
        elif isinstance(v, bool) or not isinstance(v, int) or not lo <= v <= hi:
            raise ValueError(f"{key} noto'g'ri")
        else:
            out[key] = v
    fmt = raw.get("event_format")
    if fmt is not None and fmt not in FORMATS:
        raise ValueError("format noto'g'ri")
    out["event_format"] = fmt
    pv = raw.get("preferred_venue_id")
    if pv is not None and pv not in venue_ids:
        warnings.append("Taklif qilingan maydon topilmadi: e'tiborga olinmadi.")
        pv = None
    out["preferred_venue_id"] = pv
    for key in ("needs_translation", "needs_transfer", "needs_catering"):
        v = raw.get(key, False)
        if not isinstance(v, bool):
            raise ValueError(f"{key} bool emas")
        out[key] = v
    return out, warnings


def _finish(core: dict, parsed_by: str, warnings: list[str], confidence: float | None) -> dict:
    missing = [k for k in REQUIRED if not core.get(k)]
    if confidence is None:
        confidence = round((len(REQUIRED) - len(missing)) / len(REQUIRED) * 0.9, 2)
    return {**core, "parsed_by": parsed_by, "confidence": max(0.0, min(1.0, float(confidence))),
            "missing_fields": missing, "warnings": warnings}


async def parse_brief(text: str, region_keys: set[str], venue_ids: set[str]) -> dict:
    if settings.llm_api_key:
        try:
            raw = await asyncio.wait_for(llm.generate_json(text, sorted(region_keys)), settings.llm_timeout_seconds)
            core, warnings = sanitize(raw, region_keys, venue_ids)
            conf = raw.get("confidence") if isinstance(raw.get("confidence"), (int, float)) and not isinstance(raw.get("confidence"), bool) else None
            return _finish(core, "llm", warnings, conf)
        except Exception as e:  # noqa: BLE001  (tarmoq, timeout, noto'g'ri javob...): hech qachon 500 emas
            log.warning("LLM ishlatilmadi, regex zaxirasi: %s", type(e).__name__)  # matn va kalit loglanmaydi
    core, warnings = regex_parse(text, venue_ids)
    return _finish(core, "fallback", warnings, None)
