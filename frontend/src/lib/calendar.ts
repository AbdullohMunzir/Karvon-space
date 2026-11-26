/** Kalendar yordamchilari: ko'p oylik YYYY-MM-DD rejim + eski dekabr 2026 funksiyalari bilan mos. */
export const YEAR = 2026;
export const MONTH = 11; // 0-indeksli: dekabr
export const DAYS = 31;
export const WEEKDAYS = ["Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"];

export const leadingBlanks = (): number => (new Date(YEAR, MONTH, 1).getDay() + 6) % 7;

export type DayState = "free" | "booked" | "pending" | "past";
export interface Availability { booked: number[]; pending: number[] }

export const dayState = (a: Availability, d: number): DayState => (a.booked.includes(d) ? "booked" : a.pending.includes(d) ? "pending" : "free");

/** Tadbir kunlari + montaj kunlari (oldin) oy ichida va hammasi bo'sh bo'lishi shart. */
export function rangeFree(a: Availability, start: number, duration: number, setup = 0): boolean {
  const first = start - setup, last = start + duration - 1;
  if (first < 1 || last > DAYS) return false;
  for (let d = first; d <= last; d++) if (dayState(a, d) !== "free") return false;
  return true;
}

/** Tanlangan oraliq qamrab olgan kunlar (montaj bilan) — kalendarda ajratish uchun. */
export function selectionDays(start: number | null, duration: number, setup = 0): { setup: number[]; event: number[] } {
  if (start === null) return { setup: [], event: [] };
  return {
    setup: Array.from({ length: setup }, (_, i) => start - setup + i),
    event: Array.from({ length: duration }, (_, i) => start + i),
  };
}

// ---- Ko'p oylik YYYY-MM-DD kalendar yordamchilari ----
const pad2 = (n: number): string => String(n).padStart(2, "0");

export function formatIsoDate(year: number, month1to12: number, day: number): string {
  return `${year}-${pad2(month1to12)}-${pad2(day)}`;
}

export function todayIso(now = new Date()): string {
  return formatIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function daysInMonth(year: number, month1to12: number): number {
  return new Date(year, month1to12, 0).getDate();
}

export function monthLeadingBlanks(year: number, month1to12: number): number {
  return (new Date(year, month1to12 - 1, 1).getDay() + 6) % 7;
}

export function shiftYearMonth(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 12) - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}`;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

export function addDaysIso(iso: string, delta: number): string {
  const dt = parseIsoDate(iso);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function daysUntilIso(targetIso: string, minIso = todayIso()): number {
  const a = parseIsoDate(minIso).getTime();
  const b = parseIsoDate(targetIso).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function isoRangeFree(
  daysMap: Record<string, string>,
  startIso: string,
  duration: number,
  setup = 0,
  minIso = "0000-00-00",
): boolean {
  for (let offset = -setup; offset < duration; offset++) {
    const iso = addDaysIso(startIso, offset);
    if (iso < minIso) return false;
    const st = daysMap[iso] ?? "free";
    if (st !== "free") return false;
  }
  return true;
}

export function isoSelectionSet(
  startIso: string | null,
  duration: number,
  setup = 0,
): { setup: Set<string>; event: Set<string> } {
  const s = new Set<string>();
  const e = new Set<string>();
  if (!startIso) return { setup: s, event: e };
  for (let i = -setup; i < 0; i++) s.add(addDaysIso(startIso, i));
  for (let i = 0; i < duration; i++) e.add(addDaysIso(startIso, i));
  return { setup: s, event: e };
}
