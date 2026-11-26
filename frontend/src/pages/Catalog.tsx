import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { getRegions, getVenues } from "../api/endpoints";
import type { VenueFilters } from "../api/types";
import { IconArrow, IconSearch } from "../components/Icons";
import { EventStepBar } from "../components/EventStepBar";
import { Badge, Card, ErrorBox, Field, Skeleton, buttonPrimary, buttonSecondary, fieldClass } from "../components/Ui";
import { UzbekistanMap } from "../components/UzbekistanMap";
import { VenueCard } from "../components/VenueCard";
import { useAsync } from "../hooks/useAsync";
import { useDebounced } from "../hooks/useDebounced";
import { dateRange, formatInt, formatUZS } from "../lib/format";
import { formatCategoryLabel, useI18n } from "../state/i18n";

const FORMATS = ["Konferensiya & Forum", "Ko‘rgazma & Ekspo", "Korporativ Sayohat & Retret"];
const CAPS = [300, 450, 700];

export default function Catalog() {
  const { lang, tr } = useI18n();
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const [qInput, setQInput] = useState(sp.get("q") ?? "");
  const q = useDebounced(qInput, 300);

  const filters: VenueFilters = useMemo(() => ({
    q: q || undefined,
    region: sp.get("region") || undefined,
    day: sp.get("day") ? Number(sp.get("day")) : undefined,
    format: sp.get("format") || undefined,
    min_cap: sp.get("cap") ? Number(sp.get("cap")) : undefined,
  }), [q, sp]);
  const active = Boolean(qInput || sp.get("region") || sp.get("day") || sp.get("format") || sp.get("cap"));

  const set = (k: string, v: string) => setSp((prev) => { const n = new URLSearchParams(prev); v ? n.set(k, v) : n.delete(k); return n; }, { replace: true });
  const reset = () => { setQInput(""); setSp({}, { replace: true }); };
  useEffect(() => {
    setSp((prev) => { const n = new URLSearchParams(prev); q ? n.set("q", q) : n.delete("q"); return n.toString() === prev.toString() ? prev : n; }, { replace: true });
  }, [q, setSp]);

  const regions = useAsync((s) => getRegions(s), []);
  const venues = useAsync((s) => getVenues(filters, s), [JSON.stringify(filters)]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const items = venues.data?.items ?? [];
  const [activeRegionKeys, setActiveRegionKeys] = useState<string[] | null>(null);
  useEffect(() => {
    if (!active && venues.data?.items) {
      setActiveRegionKeys(Array.from(new Set(venues.data.items.map((v) => v.region_key))));
    }
  }, [active, venues.data]);
  const filterRegions = useMemo(() => {
    const all = regions.data?.items ?? [];
    if (!activeRegionKeys || activeRegionKeys.length === 0) return all;
    return all.filter((r) => activeRegionKeys.includes(r.key));
  }, [regions.data, activeRegionKeys]);
  const regionName = (k: string) => regions.data?.items.find((r) => r.key === k)?.name ?? k;
  useEffect(() => {
    if (items.length && !items.some((v) => v.id === selectedId)) setSelectedId(items[0].id);
    if (!items.length) setSelectedId(null);
  }, [items, selectedId]);
  const selected = items.find((v) => v.id === selectedId) ?? null;

  return (
    <div>
      <EventStepBar step={1} />
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-bold">
          {tr("1-qadam: Tadbiringiz uchun zal tanlang", "Шаг 1: Выберите зал для мероприятия", "Step 1: Pick a venue for your event")}
        </h1>
        {venues.data && (
          <p className="text-sm text-ink2" aria-label={tr("Umumiy ko‘rsatkichlar", "Общая статистика", "Overview metrics")}>
            <b className="tnum text-ink">{venues.data.total_regions}</b> {tr("hudud", "рег.", "regions")} · <b className="tnum text-ink">{venues.data.total_venues}</b> {tr("ta maydon", "площ.", "venues")} · <b className="tnum text-ok">{formatInt(venues.data.total_rooms)}</b> {tr("xona fondi", "ном.", "rooms pool")}
          </p>
        )}
      </div>

      <Card className="mb-5">
        <form role="search" onSubmit={(e) => e.preventDefault()} className="grid grid-cols-1 items-end gap-3 md:grid-cols-[1.4fr_1fr_1fr_1fr_1fr_auto]">
          <Field label={tr("Qidiruv", "Поиск", "Search")} htmlFor="f-q">
            <div className="relative">
              <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink2" />
              <input id="f-q" className={`${fieldClass} pl-9`} placeholder={tr("Zal yoki shahar nomi…", "Название зала или города…", "Venue or city name…")} value={qInput} onChange={(e) => setQInput(e.target.value)} />
            </div>
          </Field>
          <Field label={tr("Viloyat", "Регион", "Region")} htmlFor="f-region">
            <select id="f-region" className={fieldClass} value={sp.get("region") ?? ""} onChange={(e) => set("region", e.target.value)}>
              <option value="">{tr("Barcha viloyatlar", "Все регионы", "All regions")}</option>
              {filterRegions.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
            </select>
          </Field>
          <Field label={tr("Sana", "Дата", "Date")} htmlFor="f-day">
            <select id="f-day" className={fieldClass} value={sp.get("day") ?? ""} onChange={(e) => set("day", e.target.value)}>
              <option value="">{tr("Istalgan sana", "Любая дата", "Any date")}</option>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>{dateRange(d, 1, lang)}, 2026</option>
              ))}
            </select>
          </Field>
          <Field label={tr("Format", "Формат", "Format")} htmlFor="f-format">
            <select id="f-format" className={fieldClass} value={sp.get("format") ?? ""} onChange={(e) => set("format", e.target.value)}>
              <option value="">{tr("Barcha formatlar", "Все форматы", "All formats")}</option>
              {FORMATS.map((f) => <option key={f} value={f}>{formatCategoryLabel(f, lang)}</option>)}
            </select>
          </Field>
          <Field label={tr("Sig‘im", "Вместимость", "Capacity")} htmlFor="f-cap">
            <select id="f-cap" className={fieldClass} value={sp.get("cap") ?? ""} onChange={(e) => set("cap", e.target.value)}>
              <option value="">{tr("Istalgan", "Любая", "Any")}</option>
              {CAPS.map((c) => <option key={c} value={c}>{c}+ {tr("delegat", "чел.", "delegates")}</option>)}
            </select>
          </Field>
          {active && <button type="button" onClick={reset} className={buttonSecondary}>{tr("Tozalash", "Сбросить", "Clear")}</button>}
        </form>
      </Card>

      {venues.error && <ErrorBox error={venues.error} onRetry={venues.reload} />}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_460px]">
        <div aria-busy={venues.loading}>
          {!venues.data && venues.loading ? (
            <div className="grid gap-4 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-56" />)}</div>
          ) : items.length === 0 && !venues.error ? (
            <Card className="text-center">
              <h2 className="text-base font-bold">{tr("Tanlangan shartlarga mos bo‘sh maydon topilmadi", "Свободных площадок по этим условиям не найдено", "No available venues match these filters")}</h2>
              <p className="mt-2 text-sm text-ink2">{tr("Boshqa sana tanlang yoki filtrlarni tozalab ko‘ring.", "Выберите другую дату или сбросьте фильтры.", "Pick another date or reset filters.")}</p>
              <button type="button" onClick={reset} className={`${buttonSecondary} mt-4`}>{tr("Filtrlarni tozalash", "Сбросить фильтры", "Reset filters")}</button>
            </Card>
          ) : (
            <ul className={`grid gap-4 sm:grid-cols-2 ${venues.loading ? "opacity-60" : ""}`} aria-label={tr("Maydonlar ro‘yxati", "Список площадок", "Venues list")}>
              {items.map((v) => (
                <VenueCard key={v.id} v={v} regionName={regionName(v.region_key)} selected={v.id === selectedId} dayFilter={filters.day} onSelect={() => setSelectedId(v.id)} />
              ))}
            </ul>
          )}
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start" aria-label={tr("Xarita", "Карта", "Map")}>
          <Card>
            <div className="flex items-baseline justify-between">
              <h2 className="text-base font-bold">{tr("Viloyatlar xaritasi", "Карта регионов", "Regions map")}</h2>
              <Badge>{tr("Barcha oylar ochiq", "Все месяцы открыты", "All months open")} · {items.length} {tr("ta maydon", "площ.", "venues")}</Badge>
            </div>
            {regions.data ? (
              <UzbekistanMap regions={regions.data.items} viewBox={regions.data.view_box} venues={items} selectedId={selectedId} onSelect={setSelectedId} onOpen={(id) => navigate(`/venues/${id}`)} />
            ) : regions.error ? <ErrorBox error={regions.error} onRetry={regions.reload} /> : <Skeleton className="mt-3 h-60" />}
            <p className="mt-1 text-xs text-ink2">{tr("Nuqtani bosing: maydonni ajratadi. Ikki marta bosing: tadbir konstruktori.", "Нажмите точку для выбора. Двойной клик — конструктор.", "Click a pin to preview. Double-click to configure.")}</p>
            {selected && (
              <div className="mt-4 rounded-xl bg-sand p-4" data-testid="map-preview">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-brand">{regionName(selected.region_key)} · {selected.arch_label}</p>
                <p className="mt-1 font-bold">{selected.name}</p>
                <p className="mt-1 text-xs text-ink2">
                  <span className="tnum">{formatInt(selected.capacity)}</span> {tr("delegat", "чел.", "guests")} · <span className="tnum">{selected.base_rooms}</span> {tr("xona", "ном.", "rooms")} · <span className="tnum">{formatUZS(selected.price_per_day, lang)}</span> / {tr("kun", "день", "day")}
                </p>
                <Link to={`/venues/${selected.id}`} className={`${buttonPrimary} mt-3`}>
                  {tr("Tanlash va xizmat yig‘ish", "Выбрать и собрать услуги", "Select & add services")} <IconArrow />
                </Link>
              </div>
            )}
          </Card>
        </aside>
      </div>
    </div>
  );
}
