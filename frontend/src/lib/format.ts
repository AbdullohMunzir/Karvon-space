import type { Lang } from "../state/i18n";

export const formatInt = (n: number): string => Math.trunc(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");

const CURRENCY_UNIT: Record<Lang, string> = { uz: "so‘m", ru: "сум", en: "UZS" };

const MONTHS_FULL: Record<Lang, readonly string[]> = {
  uz: ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"],
  ru: ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};

const MONTHS_NOM_RU = [
  "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
  "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
] as const;

const MONTHS_SHORT: Record<Lang, readonly string[]> = {
  uz: ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"],
  ru: ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

export const formatUZS = (n: number, lang: Lang = "uz"): string => `${formatInt(n)} ${CURRENCY_UNIT[lang]}`;
export const formatKw = (n: number): string => `${Number.isInteger(n) ? n : n.toFixed(1)} kW`;

export const dayLabel = (d: number, lang: Lang = "uz"): string =>
  lang === "en" ? `Dec ${d}` : `${d}-${MONTHS_SHORT[lang][11]}`;

export const dateRange = (start: number, nights: number, lang: Lang = "uz"): string => {
  if (lang === "en") return nights === 1 ? `Dec ${start}` : `Dec ${start}–${start + nights - 1}`;
  return nights === 1 ? `${start}-${MONTHS_FULL[lang][11]}` : `${start}–${start + nights - 1}-${MONTHS_FULL[lang][11]}`;
};

export function monthYearLabel(year: number, month1to12: number, lang: Lang = "uz"): string {
  const mIdx = Math.max(0, Math.min(11, month1to12 - 1));
  if (lang === "ru") return `${MONTHS_NOM_RU[mIdx]} ${year}`;
  const raw = MONTHS_FULL[lang][mIdx];
  const cap = raw.charAt(0).toUpperCase() + raw.slice(1);
  return `${cap} ${year}`;
}

function parseIsoUtc(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

export function isoDateRange(isoStart: string, days = 1, lang: Lang = "uz"): string {
  const start = parseIsoUtc(isoStart);
  const end = new Date(start.getTime());
  end.setUTCDate(end.getUTCDate() + Math.max(1, days) - 1);
  const sd = start.getUTCDate();
  const sm = start.getUTCMonth();
  const ed = end.getUTCDate();
  const em = end.getUTCMonth();

  if (days <= 1) {
    if (lang === "en") return `${MONTHS_SHORT.en[sm]} ${sd}`;
    return `${sd}-${MONTHS_FULL[lang][sm]}`;
  }
  if (sm === em && start.getUTCFullYear() === end.getUTCFullYear()) {
    if (lang === "en") return `${MONTHS_SHORT.en[sm]} ${sd}–${ed}`;
    return `${sd}–${ed}-${MONTHS_FULL[lang][sm]}`;
  }
  if (lang === "en") return `${MONTHS_SHORT.en[sm]} ${sd} – ${MONTHS_SHORT.en[em]} ${ed}`;
  return `${sd}-${MONTHS_FULL[lang][sm]} – ${ed}-${MONTHS_FULL[lang][em]}`;
}

export const bookingDatesLocalized = (iso: string, days: number, lang: Lang = "uz"): string => {
  const r = isoDateRange(iso, days, lang);
  const year = iso.slice(0, 4) || "2026";
  return lang === "ru" ? `${r} ${year}` : `${r}, ${year}`;
};
