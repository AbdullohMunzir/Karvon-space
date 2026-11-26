import {
  WEEKDAYS,
  daysInMonth,
  formatIsoDate,
  isoRangeFree,
  isoSelectionSet,
  monthLeadingBlanks,
} from "../lib/calendar";
import { isoDateRange, monthYearLabel } from "../lib/format";
import { useI18n, type Lang } from "../state/i18n";

interface Props {
  month: string; // YYYY-MM
  daysMap: Record<string, string>; // YYYY-MM-DD -> free | booked | pending
  minIso: string; // YYYY-MM-DD
  duration: number;
  setup: number;
  selectedIso: string | null;
  onPick: (isoDate: string) => void;
}

const WD_BY_LANG: Record<Lang, string[]> = {
  uz: WEEKDAYS,
  ru: ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"],
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
};

const STATE_LABEL: Record<"free" | "booked" | "pending" | "past", Record<Lang, string>> = {
  free: { uz: "bo‘sh", ru: "свободно", en: "free" },
  booked: { uz: "band", ru: "занято", en: "booked" },
  pending: { uz: "kutilmoqda", ru: "ожидание", en: "pending" },
  past: { uz: "o‘tgan sana", ru: "прошедшая дата", en: "past date" },
};

/** Ko'p oylik jonli kalendar (YYYY-MM-DD): kelajak oylar ochiq, faqat o'tgan va real bron qilingan sanalar yopiq. */
export function Calendar({ month, daysMap, minIso, duration, setup, selectedIso, onPick }: Props) {
  const { lang, tr } = useI18n();
  const [yearNum, monthNum] = month.split("-").map(Number);
  const year = yearNum || 2026;
  const mo = monthNum || 12;
  const totalDays = daysInMonth(year, mo);
  const blanks = monthLeadingBlanks(year, mo);
  const sel = isoSelectionSet(selectedIso, duration, setup);

  return (
    <div>
      <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold uppercase text-ink2" aria-hidden="true">
        {WD_BY_LANG[lang].map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div role="grid" aria-label={monthYearLabel(year, mo, lang)} className="mt-1.5 grid grid-cols-7 gap-1.5">
        {Array.from({ length: blanks }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {Array.from({ length: totalDays }, (_, i) => i + 1).map((d) => {
          const iso = formatIsoDate(year, mo, d);
          const isPast = iso < minIso;
          const rawStatus = daysMap[iso] ?? "free";
          const st: "free" | "booked" | "pending" | "past" = isPast
            ? "past"
            : rawStatus === "booked"
              ? "booked"
              : rawStatus === "pending"
                ? "pending"
                : "free";
          const fits = st === "free" && isoRangeFree(daysMap, iso, duration, setup, minIso);
          const isEvent = sel.event.has(iso);
          const isSetup = sel.setup.has(iso);
          const cls = isEvent
            ? "bg-brand text-white border-brand"
            : isSetup
              ? "bg-gold-bg text-gold border-gold"
              : st === "booked"
                ? "bg-bad-bg text-bad border-transparent line-through"
                : st === "pending"
                  ? "bg-gold-bg text-gold border-transparent"
                  : st === "past"
                    ? "bg-sand/60 text-ink2/50 border-transparent"
                    : fits
                      ? "bg-card border-line hover:border-brand"
                      : "bg-sand text-ink2 border-transparent";
          const reason =
            st !== "free"
              ? STATE_LABEL[st][lang]
              : fits
                ? STATE_LABEL.free[lang]
                : tr(
                    `${duration} kunlik tadbir${setup ? " va montaj" : ""} sig‘maydi`,
                    `Не помещается ${duration} дн.${setup ? " и монтаж" : ""}`,
                    `Does not fit ${duration} day(s)${setup ? " + setup" : ""}`,
                  );
          return (
            <button
              key={iso}
              type="button"
              role="gridcell"
              disabled={!fits}
              aria-selected={isEvent}
              aria-label={`${isoDateRange(iso, 1, lang)}: ${isSetup ? tr("montaj kuni", "день монтажа", "setup day") : reason}`}
              title={reason}
              onClick={() => onPick(iso)}
              className={`tnum min-h-11 rounded-xl border text-sm font-semibold disabled:cursor-not-allowed ${cls}`}
            >
              {d}
            </button>
          );
        })}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink2" aria-label={tr("Belgilar", "Обозначения", "Legend")}>
        <li><span className="mr-1 inline-block h-3 w-3 rounded border border-line bg-card align-middle" />{tr("Bo‘sh", "Свободно", "Free")}</li>
        <li><span className="mr-1 inline-block h-3 w-3 rounded bg-bad-bg align-middle" />{tr("Band", "Занято", "Booked")}</li>
        <li><span className="mr-1 inline-block h-3 w-3 rounded bg-gold-bg align-middle" />{tr("Kutilmoqda / montaj", "Ожидание / монтаж", "Pending / setup")}</li>
        <li><span className="mr-1 inline-block h-3 w-3 rounded bg-brand align-middle" />{tr("Tanlangan", "Выбрано", "Selected")}</li>
      </ul>
    </div>
  );
}
