import type { Lang } from "../state/i18n";

export function greeting(now: Date = new Date(), lang: Lang = "uz"): string {
  const h = now.getHours();
  if (lang === "ru") {
    return h < 5 ? "Доброй ночи" : h < 12 ? "Доброе утро" : h < 18 ? "Добрый день" : "Добрый вечер";
  }
  if (lang === "en") {
    return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  }
  return h < 5 ? "Xayrli tun" : h < 12 ? "Xayrli tong" : h < 18 ? "Xayrli kun" : "Xayrli kech";
}

export const firstName = (full: string): string => full.trim().split(/\s+/)[0] ?? "";

const MONTHS: Record<Lang, string[]> = {
  uz: ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"],
  ru: ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};

const WEEKDAYS: Record<Lang, string[]> = {
  uz: ["yakshanba", "dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba"],
  ru: ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};

export const uzDate = (d: Date = new Date(), lang: Lang = "uz"): string => {
  if (lang === "en") return `${MONTHS.en[d.getMonth()]} ${d.getDate()}, ${WEEKDAYS.en[d.getDay()]}`;
  if (lang === "ru") return `${d.getDate()} ${MONTHS.ru[d.getMonth()]}, ${WEEKDAYS.ru[d.getDay()]}`;
  return `${d.getDate()}-${MONTHS.uz[d.getMonth()]}, ${WEEKDAYS.uz[d.getDay()]}`;
};
