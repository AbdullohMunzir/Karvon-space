import type { Addon } from "../api/types";

export type Translator = (uz: string, ru: string, en: string) => string;

export interface TimePreset {
  id: string;
  uz: string;
  ru: string;
  en: string;
}

export const TIME_PRESETS: readonly TimePreset[] = [
  { id: "09:00–13:00", uz: "Ertalab", ru: "Утро", en: "Morning" },
  { id: "09:00–18:00", uz: "To‘liq kun", ru: "Весь день", en: "Full day" },
  { id: "18:00–22:00", uz: "Kechki", ru: "Вечер", en: "Evening" },
] as const;

export const DEFAULT_TIME_SLOT = "09:00–18:00";

const SLOT_RE = /^(\d{2}):(\d{2})[–-](\d{2}):(\d{2})$/;

export function parseTimeSlot(slot: string | null | undefined): { start: string; end: string; startMin: number; endMin: number } | null {
  if (!slot) return null;
  const m = SLOT_RE.exec(slot.trim());
  if (!m) return null;
  const [, sh, sm, eh, em] = m;
  const startMin = Number(sh) * 60 + Number(sm);
  const endMin = Number(eh) * 60 + Number(em);
  if (endMin <= startMin) return null;
  return { start: `${sh}:${sm}`, end: `${eh}:${em}`, startMin, endMin };
}

export type AddonKind = "catering" | "transport" | "bundle" | "av" | "hotel";

/** Xizmat turini va nomini tahlil qilib Katering, Transport yoki AV guruhiga ajratadi. */
export function classifyAddonKind(a: Addon): AddonKind {
  if (a.vendor_type === "hotel") return "hotel";
  if (a.vendor_type === "expo_av") return "av";
  if (a.vendor_type === "catering") return "catering";
  if (a.vendor_type === "transport") return "transport";
  const text = `${a.category} ${a.name}`.toLowerCase();
  const hasCatering = /(kofe|keytering|katering|tushlik|ovqat|furshet|furšet|gala|dinner|lunch|coffee)/.test(text);
  const hasTransport = /(transfer|transport|avtobus|mikroavtobus|sprinter|shuttle|aeroport|vokzal)/.test(text);
  if (hasCatering && !hasTransport) return "catering";
  if (hasTransport && !hasCatering) return "transport";
  return "bundle";
}

export function addonKindBadge(kind: AddonKind, tr: Translator): string {
  switch (kind) {
    case "catering":
      return tr("Keytering", "Кейтеринг", "Catering");
    case "transport":
      return tr("Transport", "Транспорт", "Transport");
    case "bundle":
      return tr("Keytering & Transport", "Кейтеринг и Транспорт", "Catering & Transport");
    case "av":
      return tr("Ekspo / AV", "Экспо / AV", "Expo / AV");
    default:
      return tr("Xonalar", "Номера", "Rooms");
  }
}

export interface SmartRecommendations {
  slotUsed: string;
  cateringTitle: string;
  cateringDetail: string;
  transportTitle: string;
  transportDetail: string;
}

/** Tanlangan vaqt oralig'i, davomiylik va xonalar holatiga qarab Katering va Transport tavsiyalarini tuzadi. */
export function buildRecommendations(
  timeSlot: string | null,
  duration: number,
  rooms: number,
  tr: Translator,
): SmartRecommendations {
  const slotUsed = timeSlot || DEFAULT_TIME_SLOT;
  const parsed = parseTimeSlot(slotUsed);
  const startMin = parsed?.startMin ?? 9 * 60;
  const endMin = parsed?.endMin ?? 18 * 60;

  let cateringTitle: string;
  let cateringDetail: string;
  if (startMin >= 16 * 60) {
    cateringTitle = tr("Kechki furšet va Gala qabul", "Вечерний фуршет и гала-ужин", "Evening reception & buffet");
    cateringDetail = tr(
      `${slotUsed} kechki tadbir uchun furšet stoli va issiq ichimliklar tavsiya etiladi.`,
      `Для вечернего формата (${slotUsed}) рекомендуются фуршет и приветственные напитки.`,
      `For evening events (${slotUsed}), a standing reception and light dinner menu are recommended.`,
    );
  } else if (endMin <= 14 * 60) {
    cateringTitle = tr("Kofe-breyk va yengil gazaklar", "Кофе-брейк и лёгкие закуски", "Coffee break & refreshments");
    cateringDetail = tr(
      `${slotUsed} yarim kunlik sessiya uchun ertalabki kofe-breyk to‘plami yetarli.`,
      `Для утренней сессии (${slotUsed}) оптимально подойдёт утренний кофе-брейк.`,
      `For morning half-day sessions (${slotUsed}), a curated coffee break set fits best.`,
    );
  } else {
    cateringTitle = tr("2× Kofe-breyk + Biznes tushlik", "2× Кофе-брейк + Бизнес-ланч", "2× Coffee breaks + Business lunch");
    cateringDetail = tr(
      `${slotUsed} to‘liq ish kuni uchun delegatlarga tanaffus va issiq tushlik tavsiya etiladi.`,
      `Для полного дня (${slotUsed}) делегатам рекомендуются 2 кофе-брейка и деловой обед.`,
      `For full-day schedules (${slotUsed}), two coffee breaks and a business lunch keep delegates energized.`,
    );
  }

  const multiOrRooms = rooms > 0 || duration >= 2;
  const transportTitle = multiOrRooms
    ? tr("Mehmonxona ↔ Zal & VIP transfer", "Трансфер Отель ↔ Зал и VIP", "Hotel ↔ Venue & VIP transfer")
    : tr("Guruh transferi (Shuttle / Sprinter)", "Групповой трансфер (Шаттл)", "Group shuttle transfer");
  const transportDetail = multiOrRooms
    ? tr(
        "Ko‘p kunlik dastur / mehmonxona tanlovi sabab delegatlar uchun markazlashgan avtobus va vokzal qatnovi tavsiya etiladi.",
        "С учётом нескольких дней или номеров рекомендуется единый трансфер между отелем, вокзалом и залом.",
        "With multi-day scheduling or hotel rooms, organized shuttle service between hotel, terminal, and hall is advised.",
      )
    : tr(
        `Ishtirokchilar ${slotUsed} vaqtida kechikmasligi uchun tashkiliy avtobus / mikroavtobus tavsiya etiladi.`,
        `Для точного сбора участников к ${slotUsed} рекомендуется групповой микроавтобус или шаттл.`,
        `Group shuttle or minibus transfer helps delegates arrive cleanly on schedule (${slotUsed}).`,
      );

  return { slotUsed, cateringTitle, cateringDetail, transportTitle, transportDetail };
}
