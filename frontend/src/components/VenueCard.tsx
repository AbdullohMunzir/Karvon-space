import { Link } from "react-router-dom";
import type { VenueListItem } from "../api/types";
import { dayLabel, formatInt, formatKw, formatUZS } from "../lib/format";
import { useI18n } from "../state/i18n";
import { IconArea, IconArrow, IconBed, IconBolt, IconUsers } from "./Icons";
import { Badge } from "./Ui";

interface Props { v: VenueListItem; regionName: string; selected: boolean; dayFilter?: number; onSelect: () => void }

export function VenueCard({ v, regionName, selected, dayFilter, onSelect }: Props) {
  const { lang, tr } = useI18n();
  const free = dayFilter
    ? <Badge tone="ok">{dayLabel(dayFilter, lang)} {tr("bo‘sh", "свободно", "free")}</Badge>
    : v.next_free_day
      ? <Badge tone="ok">{tr("Eng yaqin:", "Ближайшая:", "Earliest:")} {dayLabel(v.next_free_day, lang)}</Badge>
      : <Badge tone="bad">{tr("To‘liq band", "Всё занято", "Fully booked")}</Badge>;
  return (
    <li
      data-testid={`venue-${v.id}`}
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      className={`flex cursor-pointer flex-col rounded-2xl border bg-card p-4 transition-shadow ${selected ? "border-brand shadow-[0_0_0_1px_var(--color-brand)]" : "border-line hover:shadow-sm"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {free}
          {v.featured && <Badge tone="brand">{tr("Top joylashuv", "Топ размещение", "Promoted")}</Badge>}
        </div>
        <Badge>{v.arch_label}</Badge>
      </div>
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-brand">{regionName}</p>
      <h3 className="mt-1 text-base font-bold leading-snug">{v.name}</h3>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink2" aria-label={tr("Ko‘rsatkichlar", "Параметры", "Specs")}>
        <li className="inline-flex items-center gap-1"><IconUsers /> <span className="tnum">{formatInt(v.capacity)}</span> {tr("delegat", "чел.", "guests")}</li>
        <li className="inline-flex items-center gap-1"><IconBed /> <span className="tnum">{v.base_rooms}/{v.city_pool_rooms}</span> {tr("xona", "ном.", "rooms")}</li>
        <li className="inline-flex items-center gap-1"><IconArea /> <span className="tnum">{formatInt(v.expo_sqm)}</span> m²</li>
        <li className="inline-flex items-center gap-1"><IconBolt /> <span className="tnum">{formatKw(v.max_kw)}</span></li>
      </ul>
      <div className="mt-auto flex items-end justify-between gap-3 pt-4">
        <p className="text-lg font-bold"><span className="tnum">{formatUZS(v.price_per_day, lang)}</span><span className="ml-1 text-xs font-normal text-ink2">/ {tr("kun", "день", "day")}</span></p>
        <Link
          to={`/venues/${v.id}`}
          onClick={(e) => e.stopPropagation()}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand/10 px-4 text-sm font-semibold text-brand transition hover:bg-brand hover:text-white"
        >
          {tr("Tanlash va xizmat yig‘ish", "Выбрать и собрать", "Select & configure")} <IconArrow />
        </Link>
      </div>
      {v.data_source === "demo" && (
        <p className="mt-2 text-[11px] text-ink2">
          {tr("Demo ma‘lumot: tasdiqlangan hamkor emas", "Демо-данные: не верифицированный партнёр", "Demo data: unverified venue passport")}
        </p>
      )}
    </li>
  );
}
