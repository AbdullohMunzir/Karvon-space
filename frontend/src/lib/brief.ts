import type { ParsedBrief } from "../api/types";
import { rangeFree, type Availability } from "./calendar";

/** AI Brief natijasidan maydon sahifasini oldindan to'ldirish uchun maslahatlar. Narx YO'Q: faqat tanlovlar. */
export interface BriefHints { startDay: number | null; duration: number | null; rooms: number | null; std: number | null; vip: number | null; delegates: number | null }

export const briefHints = (b: ParsedBrief): BriefHints => ({
  startDay: b.start_day, duration: b.duration_days, rooms: b.rooms_needed, std: b.std_booths_3x3, vip: b.vip_booths_6x3, delegates: b.delegates,
});

const CAPS = [300, 450, 700];   // katalogdagi sig'im filtri variantlari

/** Katalog URL parametrlari (filtrlar). Ko'p hudud aytilgan bo'lsa birinchisi: marshrut rejalashtirgich alohida ekran. */
export function catalogParams(b: ParsedBrief): URLSearchParams {
  const p = new URLSearchParams();
  if (b.regions[0]) p.set("region", b.regions[0]);
  if (b.event_format) p.set("format", b.event_format);
  if (b.start_day) p.set("day", String(b.start_day));
  const cap = b.delegates ? [...CAPS].reverse().find((c) => c <= b.delegates!) : undefined;
  if (cap) p.set("cap", String(cap));
  return p;
}

/** Maydon ochilganda tanlovlarga o'tkaziladigan qiymatlar (sana faqat shu maydonda bo'sh bo'lsa). */
export interface Prefill { duration: number; rooms: number; std: number; vip: number; setupDays: number; startDay: number }

export function prefill(h: BriefHints | null, avail: Availability): Partial<Prefill> {
  if (!h) return {};
  const duration = h.duration ? Math.min(3, Math.max(1, h.duration)) : 1;
  const std = h.std ?? 0, vip = h.vip ?? 0;
  const setupDays = std + vip > 0 ? 1 : 0;
  const out: Partial<Prefill> = { duration, rooms: h.rooms ?? 0, std, vip, setupDays };
  if (h.startDay && rangeFree(avail, h.startDay, duration, setupDays)) out.startDay = h.startDay;
  return out;
}
