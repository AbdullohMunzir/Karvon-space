import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getVenue, getVenueCalendar } from "../api/endpoints";
import type { Addon, EventExtrasQuote, ExpoQuote, RoomBlock, VenueDetail } from "../api/types";
import { Calendar } from "../components/Calendar";
import { EventExtrasWidget } from "../components/EventExtrasWidget";
import { EventStepBar } from "../components/EventStepBar";
import { ExpoConfigurator } from "../components/ExpoConfigurator";
import { IconBack, IconClock } from "../components/Icons";
import { RoomBlockWidget } from "../components/RoomBlockWidget";
import { Badge, Card, ErrorBox, Skeleton, buttonPrimary, fieldClass } from "../components/Ui";
import { useAsync } from "../hooks/useAsync";
import { addDaysIso, daysUntilIso, formatIsoDate, isoRangeFree, shiftYearMonth, todayIso } from "../lib/calendar";
import { bookingDatesLocalized, formatInt, formatKw, formatUZS, isoDateRange, monthYearLabel } from "../lib/format";
import {
  DEFAULT_TIME_SLOT,
  TIME_PRESETS,
  addonKindBadge,
  buildRecommendations,
  classifyAddonKind,
  parseTimeSlot,
} from "../lib/recommendations";
import { venuePhoto } from "../lib/venuePhoto";
import { formatCategoryLabel, useI18n } from "../state/i18n";
import { useDraft } from "../state/draft";

const EXPO_FORMAT = "Ko‘rgazma & Ekspo";
const DEMO_MONTH = "2026-12";
const MAX_MONTH = "2028-12";

export default function VenueDetailPage() {
  const { id = "" } = useParams();
  const { tr } = useI18n();
  const venue = useAsync((s) => getVenue(id, s), [id]);
  if (venue.error?.status === 404) {
    return (
      <Card className="text-center">
        <h1 className="text-lg font-bold">{tr("Maydon topilmadi", "Площадка не найдена", "Venue not found")}</h1>
        <p className="mt-2 text-sm text-ink2">{venue.error.message}</p>
        <Link to="/venues" className={`${buttonPrimary} mt-4`}>
          {tr("Maydonlarga qaytish", "Назад к площадкам", "Back to venues")}
        </Link>
      </Card>
    );
  }
  if (venue.error && !venue.data) return <ErrorBox error={venue.error} onRetry={venue.reload} />;
  if (!venue.data) {
    return (
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Skeleton className="h-96" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  return <Detail venue={venue.data} />;
}

function Detail({ venue }: { venue: VenueDetail }) {
  const { lang, tr } = useI18n();
  const { draft, patch, startFor } = useDraft();
  const [rb, setRb] = useState<RoomBlock | null>(null);
  const [expo, setExpo] = useState<ExpoQuote | null>(null);
  const [extrasQuote, setExtrasQuote] = useState<EventExtrasQuote | null>(null);

  useEffect(() => {
    startFor(venue.id, { booked: venue.booked_days, pending: venue.pending_days });
  }, [venue.id, venue.booked_days, venue.pending_days, startFor]);

  const validAddonSet = useMemo(() => new Set(venue.addons.map((a) => a.id)), [venue.addons]);
  useEffect(() => {
    if (draft.venueId !== venue.id) return;
    const clean = draft.addonIds.filter((x) => validAddonSet.has(x));
    if (clean.length !== draft.addonIds.length) {
      patch({ addonIds: clean });
    }
  }, [draft.venueId, draft.addonIds, venue.id, validAddonSet, patch]);

  const d =
    draft.venueId === venue.id
      ? draft
      : {
          ...draft,
          spaceId: null,
          startDay: null,
          startDate: null,
          duration: 1,
          timeSlot: null,
          withHost: false,
          rooms: 0,
          std: 0,
          vip: 0,
          setupDays: 0,
          addonIds: [] as string[],
          volunteersCount: 0,
          polygraphy: null,
          brief: draft.brief,
        };

  const minIso = todayIso();
  const minMonth = minIso.slice(0, 7);
  const initialMonth = d.startDate ? d.startDate.slice(0, 7) : DEMO_MONTH;
  const [activeMonth, setActiveMonth] = useState(initialMonth);
  const [monthCache, setMonthCache] = useState<Record<string, Record<string, string>>>({});
  const [monthBusy, setMonthBusy] = useState(false);

  const daysMap = useMemo(() => {
    const out: Record<string, string> = {};
    for (const dayNum of venue.booked_days) out[formatIsoDate(2026, 12, dayNum)] = "booked";
    for (const dayNum of venue.pending_days) out[formatIsoDate(2026, 12, dayNum)] = "pending";
    for (const mMap of Object.values(monthCache)) {
      Object.assign(out, mMap);
    }
    return out;
  }, [venue.booked_days, venue.pending_days, monthCache]);

  const expoActive = d.std + d.vip > 0;
  const setup = expoActive ? d.setupDays : 0;
  const roomsActive = d.rooms > 0;
  const selectedIso = d.startDate ?? (d.startDay !== null ? formatIsoDate(2026, 12, d.startDay) : null);
  const urgentDays = selectedIso ? daysUntilIso(selectedIso, minIso) : null;
  const isUrgent = urgentDays !== null && urgentDays >= 0 && urgentDays < 14;

  const [roomsOpen, setRoomsOpen] = useState(roomsActive);
  const [expoOpen, setExpoOpen] = useState(expoActive);
  const [customTimeOpen, setCustomTimeOpen] = useState(() => Boolean(d.timeSlot && !TIME_PRESETS.some((p) => p.id === d.timeSlot)));
  const [customStart, setCustomStart] = useState(() => parseTimeSlot(d.timeSlot)?.start ?? "09:00");
  const [customEnd, setCustomEnd] = useState(() => parseTimeSlot(d.timeSlot)?.end ?? "15:00");

  useEffect(() => {
    setRoomsOpen(false);
    setExpoOpen(false);
    setRb(null);
    setExpo(null);
    setExtrasQuote(null);
    setMonthCache({});
    setActiveMonth(DEMO_MONTH);
  }, [venue.id]);

  const loadMonth = useCallback(
    async (targetMonth: string) => {
      if (monthCache[targetMonth] || targetMonth === DEMO_MONTH) return;
      setMonthBusy(true);
      try {
        const res = await getVenueCalendar(venue.id, targetMonth);
        const mapped: Record<string, string> = {};
        for (const item of res.days) mapped[item.date] = item.status;
        setMonthCache((prev) => ({ ...prev, [targetMonth]: mapped }));
      } catch {
        /* fallback free */
      } finally {
        setMonthBusy(false);
      }
    },
    [venue.id, monthCache],
  );

  useEffect(() => {
    if (activeMonth !== DEMO_MONTH && !monthCache[activeMonth]) {
      void loadMonth(activeMonth);
    }
  }, [activeMonth, monthCache, loadMonth]);

  const showRooms = roomsOpen || roomsActive;
  const showExpo = expoOpen || expoActive;
  const supportsExpo = venue.expo_sqm > 0 || venue.formats.includes(EXPO_FORMAT);
  const customRangeInvalid = customTimeOpen && customEnd <= customStart;
  const blocked =
    selectedIso === null
      ? tr("Avval kalendardan sanani tanlang.", "Сначала выберите дату в календаре.", "Select a date from the calendar first.")
      : customRangeInvalid
        ? tr("Tugash vaqti boshlanish vaqtidan keyin bo‘lishi kerak.", "Время окончания должно быть позже начала.", "End time must be later than start time.")
        : rb && rb.shortage > 0
          ? tr(
              "Xonalar yetishmaydi: sanani yoki xonalar sonini o‘zgartiring.",
              "Недостаточно номеров: измените дату или количество номеров.",
              "Not enough rooms: change the date or room count.",
            )
          : expo && !expo.is_valid
            ? tr(
                "Ekspo limiti oshdi: stendlar sonini kamaytiring.",
                "Превышен лимит экспо: уменьшите количество стендов.",
                "Expo limit exceeded: reduce booth count.",
              )
            : null;

  const withStart = useCallback(
    (p: Partial<typeof d>) => {
      const next = { ...d, ...p };
      const nextIso = next.startDate ?? (next.startDay !== null ? formatIsoDate(2026, 12, next.startDay) : null);
      const nextSetup = next.std + next.vip > 0 ? next.setupDays : 0;
      const keep = nextIso !== null && isoRangeFree(daysMap, nextIso, next.duration, nextSetup, minIso);
      if (!keep) {
        patch({ ...p, startDay: null, startDate: null });
        return;
      }
      if (nextIso && next.startDate === null && (!addDaysIso(nextIso, next.duration - 1).startsWith(DEMO_MONTH) || !addDaysIso(nextIso, -nextSetup).startsWith(DEMO_MONTH))) {
        patch({ ...p, startDate: nextIso, startDay: null });
        return;
      }
      patch(p);
    },
    [d, daysMap, minIso, patch],
  );

  const handlePickIso = (iso: string) => {
    const endIso = addDaysIso(iso, d.duration - 1);
    const setupIso = setup > 0 ? addDaysIso(iso, -setup) : iso;
    const fitsDemoMonth = iso.startsWith(DEMO_MONTH) && endIso.startsWith(DEMO_MONTH) && setupIso.startsWith(DEMO_MONTH);
    const nextSlot = d.timeSlot ?? DEFAULT_TIME_SLOT;
    if (fitsDemoMonth) {
      patch({ startDay: Number(iso.slice(-2)), startDate: null, timeSlot: nextSlot });
    } else {
      patch({ startDate: iso, startDay: null, timeSlot: nextSlot });
    }
  };

  const toggleAddon = (a: Addon) =>
    patch({ addonIds: d.addonIds.includes(a.id) ? d.addonIds.filter((x) => x !== a.id) : [...d.addonIds, a.id] });
  const skipped = (a: Addon) => (a.vendor_type === "hotel" && roomsActive) || (a.vendor_type === "expo_av" && expoActive);

  const pickPresetSlot = (presetId: string) => {
    setCustomTimeOpen(false);
    patch({ timeSlot: presetId });
  };

  const openCustomSlot = () => {
    setCustomTimeOpen(true);
    const parsed = parseTimeSlot(d.timeSlot);
    const s = parsed?.start ?? customStart;
    const e = parsed?.end ?? customEnd;
    setCustomStart(s);
    setCustomEnd(e);
    if (e > s) patch({ timeSlot: `${s}–${e}` });
  };

  const updateCustomTimes = (nextStart: string, nextEnd: string) => {
    setCustomStart(nextStart);
    setCustomEnd(nextEnd);
    if (nextStart && nextEnd && nextEnd > nextStart) patch({ timeSlot: `${nextStart}–${nextEnd}` });
  };

  const handleHotelToggle = (need: boolean) => {
    setRoomsOpen(need);
    if (!need) {
      setRb(null);
      patch({ rooms: 0 });
    }
  };

  const handleExpoToggle = (need: boolean) => {
    setExpoOpen(need);
    if (!need) {
      setExpo(null);
      withStart({ std: 0, vip: 0, setupDays: 0 });
    }
  };

  const visibleAddons = venue.addons.filter((a) => a.vendor_type !== "hotel");
  const cateringAddons = visibleAddons.filter((a) => a.vendor_type === "catering");
  const transportAddons = visibleAddons.filter((a) => a.vendor_type === "transport");
  const bundleAddons = visibleAddons.filter((a) => a.vendor_type === "catering_transfer");
  const otherAddons = visibleAddons.filter(
    (a) => !["catering", "transport", "catering_transfer"].includes(a.vendor_type),
  );
  const recCopy = buildRecommendations(d.timeSlot, d.duration, d.rooms, tr);

  const renderAddonRow = (a: Addon, recommended: boolean) => {
    const off = skipped(a);
    const on = d.addonIds.includes(a.id);
    return (
      <li key={a.id}>
        <label
          className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
            on && !off ? "border-brand bg-peach/70" : "border-line hover:border-copper/50"
          } ${off ? "opacity-60" : ""}`}
        >
          <input type="checkbox" checked={on} disabled={off} onChange={() => toggleAddon(a)} className="mt-1 h-5 w-5 accent-brand" />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase text-ink2">{formatCategoryLabel(a.category, lang)}</span>
              {recommended && <Badge tone="brand">{addonKindBadge(classifyAddonKind(a), tr)}</Badge>}
            </span>
            <span className="mt-0.5 block text-sm font-semibold">{a.name}</span>
            <span className="block text-xs text-ink2">{tr("Hamkor", "Партнёр", "Partner")}: {a.provider_name}</span>
            {off && (
              <span className="mt-1 block text-xs font-semibold text-gold">
                {tr(
                  "Ekspo konfiguratori tanlangani uchun alohida hisoblanmaydi",
                  "Не считается отдельно при выборе экспо-конфигуратора",
                  "Not billed separately when expo configurator is active",
                )}
              </span>
            )}
          </span>
          <span className="tnum shrink-0 text-sm font-bold">
            +{formatUZS(a.price_per_day, lang)}
            <span className="block text-right text-[11px] font-normal text-ink2">/ {tr("kun", "день", "day")}</span>
          </span>
        </label>
      </li>
    );
  };

  return (
    <div>
      <EventStepBar step={2} venueId={venue.id} />
      <Link to="/venues" className="mb-4 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-ink2 hover:text-ink">
        <IconBack /> {tr("1-qadam: Boshqa zal tanlash", "Шаг 1: Выбрать другой зал", "Step 1: Choose another venue")}
      </Link>

      {/* Luxury Venue Header Banner */}
      <header className="card-elevated relative mb-6 overflow-hidden rounded-3xl bg-espresso text-white">
        <img
          src={venuePhoto(venue.id, venue.arch_type)}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 h-full w-full object-cover opacity-50 sm:w-1/2"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#2c150e] via-[#3c1d13]/95 via-58% to-transparent"
        />
        <div className="relative z-10 flex flex-wrap items-end justify-between gap-4 p-6 sm:p-7">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-copper">
              {venue.city} · {venue.arch_label}
            </p>
            <h1 className="mt-1.5 text-2xl font-bold text-white sm:text-3xl">{venue.name}</h1>
            {venue.address && <p className="mt-1 text-sm text-white/75">{venue.address}</p>}
          </div>
          <div className="rounded-2xl border border-white/15 bg-espresso-deep/75 px-4 py-3 text-right backdrop-blur-xs">
            <p className="text-xl font-bold text-white">
              <span className="tnum">{formatUZS(venue.price_per_day, lang)}</span>{" "}
              <span className="text-xs font-normal text-white/70">/ {tr("kun", "день", "day")}</span>
            </p>
            {venue.data_source === "demo" && (
              <Badge tone="gold" className="mt-1">{tr("Demo ma‘lumot", "Демо-данные", "Demo data")}</Badge>
            )}
            {venue.featured && (
              <Badge tone="brand" className="ml-1.5 mt-1">{tr("Top joylashuv", "Топ размещение", "Promoted")}</Badge>
            )}
          </div>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          <Card>
            <h2 className="text-base font-bold">{tr("Texnik pasport", "Технический паспорт", "Technical specs")}</h2>
            <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                [tr("Sig‘im", "Вместимость", "Capacity"), `${formatInt(venue.capacity)} ${tr("delegat", "делегатов", "delegates")}`],
                [tr("Xonalar", "Номера", "Rooms"), `${venue.base_rooms} (${tr("shahar", "город", "city")}: ${venue.city_pool_rooms})`],
                [tr("Ekspo maydon", "Экспо-площадь", "Expo area"), `${formatInt(venue.expo_sqm)} m²`],
                [tr("Elektr limit", "Лимит мощности", "Power limit"), formatKw(venue.max_kw)],
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl bg-page p-3">
                  <dt className="text-[11px] font-semibold uppercase text-ink2">{k}</dt>
                  <dd className="tnum mt-1 text-sm font-bold">{v}</dd>
                </div>
              ))}
            </dl>
            <ul className="mt-3 space-y-1 text-sm text-ink2">
              {Object.values(venue.specs).map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </Card>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold">
                  {tr("Jonli kalendar", "Живой календарь", "Live calendar")}:{" "}
                  {(() => {
                    const [yr, mo] = activeMonth.split("-").map(Number);
                    return monthYearLabel(yr || 2026, mo || 12, lang);
                  })()}
                </h2>
                <div role="group" aria-label={tr("Oyni tanlash", "Выбор месяца", "Month navigation")} className="flex items-center gap-1 rounded-xl bg-sand p-0.5">
                  <button
                    type="button"
                    aria-label={tr("Oldingi oy", "Предыдущий месяц", "Previous month")}
                    disabled={activeMonth <= minMonth}
                    onClick={() => setActiveMonth((m) => shiftYearMonth(m, -1))}
                    className="min-h-9 rounded-lg px-2.5 text-sm font-bold text-ink2 hover:bg-card hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label={tr("Keyingi oy", "Следующий месяц", "Next month")}
                    disabled={activeMonth >= MAX_MONTH}
                    onClick={() => setActiveMonth((m) => shiftYearMonth(m, 1))}
                    className="min-h-9 rounded-lg px-2.5 text-sm font-bold text-ink2 hover:bg-card hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    ›
                  </button>
                </div>
              </div>
              <div role="group" aria-label={tr("Tadbir davomiyligi", "Длительность мероприятия", "Event duration")} className="flex items-center gap-1 rounded-xl bg-sand p-1">
                {[1, 2, 3].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={d.duration === n}
                    onClick={() => withStart({ duration: n })}
                    className={`min-h-11 rounded-lg px-4 text-sm font-semibold ${d.duration === n ? "bg-card shadow-sm" : "text-ink2"}`}
                  >
                    {n} {tr("kun", n === 1 ? "день" : "дня", n === 1 ? "day" : "days")}
                  </button>
                ))}
              </div>
            </div>
            <div className={`mt-4 ${monthBusy ? "opacity-60" : ""}`}>
              <Calendar
                month={activeMonth}
                daysMap={daysMap}
                minIso={minIso}
                duration={d.duration}
                setup={setup}
                selectedIso={selectedIso}
                onPick={handlePickIso}
              />
            </div>
            {isUrgent && (
              <p role="note" className="mt-3 rounded-xl border border-gold/25 bg-gold-bg px-3.5 py-2.5 text-xs font-semibold text-gold">
                {tr(
                  "Tadbirgacha 14 kundan kam vaqt qoldi (shoshilinch buyurtma) — hamkorlar tasdig‘ini tezlashtirish tavsiya etiladi.",
                  "До мероприятия менее 14 дней (срочный заказ) — рекомендуем ускорить подтверждение партнёров.",
                  "Event is less than 14 days away (urgent request) — faster partner confirmation is advised.",
                )}
              </p>
            )}
            {setup > 0 && (
              <p className="mt-3 text-xs text-ink2">
                {tr(
                  `Montaj kunlari (${setup}) tadbirdan oldin band qilinadi.`,
                  `Дни монтажа (${setup}) бронируются до мероприятия.`,
                  `Setup days (${setup}) are reserved prior to the event.`,
                )}
              </p>
            )}

            <div className="mt-5 border-t border-line pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-sm font-bold text-ink">
                  <IconClock className="h-4 w-4 text-brand" />
                  {tr("Tadbir vaqt oralig‘i", "Время проведения", "Event time window")}
                </p>
                {d.timeSlot && (
                  <Badge tone="brand" className="tnum">
                    {d.timeSlot}
                  </Badge>
                )}
              </div>
              <div
                role="group"
                aria-label={tr("Vaqt oralig‘i variantlari", "Варианты времени", "Time window presets")}
                className="mt-2.5 flex flex-wrap gap-2"
              >
                {TIME_PRESETS.map((p) => {
                  const active = !customTimeOpen && d.timeSlot === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => pickPresetSlot(p.id)}
                      className={`tnum min-h-10 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                        active
                          ? "border-brand bg-peach text-brand"
                          : "border-line bg-page text-ink2 hover:border-copper/50 hover:text-ink"
                      }`}
                    >
                      {tr(p.uz, p.ru, p.en)} · {p.id}
                    </button>
                  );
                })}
                <button
                  type="button"
                  aria-pressed={customTimeOpen}
                  onClick={openCustomSlot}
                  className={`min-h-10 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                    customTimeOpen
                      ? "border-brand bg-peach text-brand"
                      : "border-line bg-page text-ink2 hover:border-copper/50 hover:text-ink"
                  }`}
                >
                  {tr("Boshqa vaqt", "Своё время", "Custom hours")}
                </button>
              </div>
              {customTimeOpen && (
                <div className="mt-3 flex flex-wrap items-end gap-3 rounded-xl border border-line bg-page p-3">
                  <div>
                    <label htmlFor="slot-start" className="block text-[11px] font-semibold uppercase text-ink2">
                      {tr("Boshlanishi", "Начало", "Start time")}
                    </label>
                    <input
                      id="slot-start"
                      type="time"
                      value={customStart}
                      onChange={(e) => updateCustomTimes(e.target.value, customEnd)}
                      className={`${fieldClass} mt-1 w-32`}
                    />
                  </div>
                  <div>
                    <label htmlFor="slot-end" className="block text-[11px] font-semibold uppercase text-ink2">
                      {tr("Tugashi", "Окончание", "End time")}
                    </label>
                    <input
                      id="slot-end"
                      type="time"
                      value={customEnd}
                      onChange={(e) => updateCustomTimes(customStart, e.target.value)}
                      className={`${fieldClass} mt-1 w-32`}
                    />
                  </div>
                  {customRangeInvalid && (
                    <p role="alert" className="text-xs font-semibold text-bad">
                      {tr("Tugash vaqti boshlanishidan katta bo‘lishi kerak.", "Время окончания должно быть больше начала.", "End time must be later than start time.")}
                    </p>
                  )}
                </div>
              )}
            </div>
          </Card>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-brand">
                  {tr("Tavsiya etiladi · Alohida hamkorlar", "Рекомендуется · Отдельные партнёры", "Recommended · Separate partners")}
                </p>
                <h2 className="mt-0.5 text-base font-bold">
                  {tr("Tadbiringiz uchun keytering va transport", "Кейтеринг и трансфер для вашего события", "Catering & transport tailored to your schedule")}
                </h2>
                <p className="mt-0.5 text-xs text-ink2">
                  {tr(
                    "Keytering va transport xizmatlari alohida hamkor kompaniyalarga Telegram orqali yuboriladi.",
                    "Запросы по кейтерингу и транспорту отправляются отдельным компаниям-партнёрам в Telegram.",
                    "Catering and transport dispatches are sent separately to independent partner companies.",
                  )}
                </p>
              </div>
              <Badge tone="gold" className="tnum">{recCopy.slotUsed}</Badge>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2" aria-label={tr("Aqlli xizmat tavsiyalari", "Умные рекомендации", "Smart service recommendations")}>
              <div className="flex flex-col gap-2.5">
                <div className="rounded-2xl border border-brand/20 bg-peach/50 p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-brand">
                    {tr("Keytering tavsiyasi", "Рекомендация по кейтерингу", "Catering recommendation")}
                  </p>
                  <p className="mt-1 text-sm font-bold text-ink">{recCopy.cateringTitle}</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink2">{recCopy.cateringDetail}</p>
                </div>
                {cateringAddons.length > 0 && (
                  <ul className="space-y-2">{cateringAddons.map((a) => renderAddonRow(a, true))}</ul>
                )}
              </div>
              <div className="flex flex-col gap-2.5">
                <div className="rounded-2xl border border-line bg-page p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-ink2">
                    {tr("Transport / Transfer tavsiyasi", "Рекомендация по транспорту", "Transport & transfer recommendation")}
                  </p>
                  <p className="mt-1 text-sm font-bold text-ink">{recCopy.transportTitle}</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink2">{recCopy.transportDetail}</p>
                </div>
                {transportAddons.length > 0 && (
                  <ul className="space-y-2">{transportAddons.map((a) => renderAddonRow(a, true))}</ul>
                )}
                <label
                  className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                    d.withHost ? "border-brand bg-peach/70" : "border-line bg-page hover:border-copper/50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={d.withHost}
                    onChange={() => patch({ withHost: !d.withHost })}
                    className="mt-1 h-5 w-5 accent-brand"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase text-ink2">
                        {tr("Transport qo‘shimchasi", "Опция трансфера", "Transport add-on")}
                      </span>
                      <Badge tone="gold">{tr("Host bilan / Hostsiz", "С хостом / Без", "With / without host")}</Badge>
                    </span>
                    <span className="mt-0.5 block text-sm font-semibold">
                      {tr(
                        "Host / delegat kutib oluvchi hamrohligi bilan",
                        "С сопровождением хоста / координатора делегатов",
                        "Include dedicated transport host / delegate greeter",
                      )}
                    </span>
                    <span className="block text-xs text-ink2">
                      {tr(
                        "Aeroport, vokzal va zal kirishida delegatlarni kutib olish hamda transferni muvofiqlashtirish uchun.",
                        "Встреча делегатов в аэропорту, на вокзале и у зала + координация посадки.",
                        "On-site host greets arrivals at airport/station/venue and coordinates delegate boarding.",
                      )}
                    </span>
                  </span>
                </label>
              </div>
            </div>

            {bundleAddons.length > 0 && (
              <ul className="mt-3 space-y-2">{bundleAddons.map((a) => renderAddonRow(a, true))}</ul>
            )}

            {otherAddons.length > 0 && (
              <div className="mt-4 border-t border-line pt-4">
                <h3 className="text-sm font-bold text-ink">
                  {tr("Qo‘shimcha AV va tadbir xizmatlari", "Дополнительные AV- и ивент-услуги", "Additional AV & event services")}
                </h3>
                <ul className="mt-2.5 space-y-2">{otherAddons.map((a) => renderAddonRow(a, false))}</ul>
              </div>
            )}
          </Card>

          {supportsExpo ? (
            <div className="space-y-3">
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold">
                      {tr(
                        "Tadbirda stendlar (homiy yoki ko‘rgazma burchaklari) bo‘ladimi?",
                        "Будут ли на мероприятии стенды (спонсорские или экспо)?",
                        "Will your event include exhibition or sponsor booths?",
                      )}
                    </h2>
                    <p className="mt-0.5 text-xs text-ink2">
                      {tr(
                        `Zalda ${formatInt(venue.expo_sqm)} m² maydon va ${formatKw(venue.max_kw)} elektr zaxirasi bor (3×3 m va 6×3 m VIP stendlar).`,
                        `Площадь ${formatInt(venue.expo_sqm)} м² и лимит мощности ${formatKw(venue.max_kw)} (стенды 3×3 м и 6×3 м VIP).`,
                        `${formatInt(venue.expo_sqm)} m² space and ${formatKw(venue.max_kw)} power available (3×3 m and 6×3 m VIP booths).`,
                      )}
                    </p>
                  </div>
                  <div
                    role="group"
                    aria-label={tr("Stendlar kerakmi", "Нужны ли стенды", "Exhibition booths toggle")}
                    className="flex items-center gap-1 rounded-xl bg-sand p-1"
                  >
                    <button
                      type="button"
                      aria-pressed={!showExpo}
                      onClick={() => handleExpoToggle(false)}
                      className={`min-h-10 rounded-lg px-3.5 text-xs font-semibold ${!showExpo ? "bg-card text-ink shadow-sm" : "text-ink2"}`}
                    >
                      {tr("Yo‘q", "Нет", "No")}
                    </button>
                    <button
                      type="button"
                      aria-pressed={showExpo}
                      onClick={() => handleExpoToggle(true)}
                      className={`min-h-10 rounded-lg px-3.5 text-xs font-semibold ${showExpo ? "bg-brand text-white shadow-sm" : "text-ink2"}`}
                    >
                      {tr("Ha, stendlar bo‘ladi", "Да, будут стенды", "Yes, add booths")}
                    </button>
                  </div>
                </div>
              </Card>
              {showExpo && (
                <ExpoConfigurator
                  venueId={venue.id}
                  std={d.std}
                  vip={d.vip}
                  setupDays={d.setupDays}
                  onResult={setExpo}
                  onChange={(p) =>
                    withStart({
                      ...(p.std !== undefined ? { std: p.std } : {}),
                      ...(p.vip !== undefined ? { vip: p.vip } : {}),
                      ...(p.setupDays !== undefined ? { setupDays: p.setupDays } : {}),
                    })
                  }
                />
              )}
            </div>
          ) : (
            <Card>
              <h2 className="text-base font-bold">{tr("Ko‘rgazma stendlari", "Выставочные стенды", "Exhibition booths")}</h2>
              <p className="mt-1 text-sm text-ink2">
                {tr(
                  "Bu zalda alohida stend maydoni mavjud emas.",
                  "В этом зале нет отдельной площади под стенды.",
                  "This hall has no separate exhibition booth area.",
                )}
              </p>
            </Card>
          )}

          <div className="space-y-3">
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold">
                    {tr("Mehmonxona xonalari kerakmi?", "Нужны ли номера в отеле?", "Need hotel rooms for delegates?")}
                  </h2>
                  <p className="mt-0.5 text-xs text-ink2">
                    {d.duration >= 2 && !showRooms
                      ? tr(
                          "Ko‘p kunlik tadbir uchun delegatlarga xona kerak bo‘lishi mumkin — qo‘shamizmi?",
                          "Для многодневного мероприятия делегатам могут понадобиться номера — добавить?",
                          "For a multi-day event, delegates may need accommodation — would you like to add rooms?",
                        )
                      : tr(
                          "1 kunlik tadbirda shart emas; kerak bo‘lsa Split Room Block orqali taqsimlanadi.",
                          "Для однодневного события не обязательно; при необходимости распределение через Split Room Block.",
                          "Optional for 1-day events; uses Split Room Block allocation across nearby hotels.",
                        )}
                  </p>
                </div>
                <div
                  role="group"
                  aria-label={tr("Mehmonxona kerakmi", "Нужен ли отель", "Hotel rooms toggle")}
                  className="flex items-center gap-1 rounded-xl bg-sand p-1"
                >
                  <button
                    type="button"
                    aria-pressed={!showRooms}
                    onClick={() => handleHotelToggle(false)}
                    className={`min-h-10 rounded-lg px-3.5 text-xs font-semibold ${!showRooms ? "bg-card text-ink shadow-sm" : "text-ink2"}`}
                  >
                    {tr("Yo‘q", "Нет", "No")}
                  </button>
                  <button
                    type="button"
                    aria-pressed={showRooms}
                    onClick={() => handleHotelToggle(true)}
                    className={`min-h-10 rounded-lg px-3.5 text-xs font-semibold ${showRooms ? "bg-brand text-white shadow-sm" : "text-ink2"}`}
                  >
                    {tr("Ha, xonalar kerak", "Да, нужны номера", "Yes, need rooms")}
                  </button>
                </div>
              </div>
            </Card>
            {showRooms && (
              <RoomBlockWidget
                venueId={venue.id}
                rooms={d.rooms}
                nights={d.duration}
                startDay={d.startDay}
                startDate={d.startDate}
                poolRooms={venue.city_pool_rooms}
                baseRooms={venue.base_rooms}
                onRooms={(n) => patch({ rooms: n })}
                onResult={setRb}
              />
            )}
          </div>

          <EventExtrasWidget
            venueId={venue.id}
            capacity={venue.capacity}
            durationDays={d.duration}
            expoBoothsCount={d.std + d.vip}
            volunteersCount={d.volunteersCount ?? 0}
            polygraphy={d.polygraphy ?? null}
            onChangeVolunteers={(volunteersCount) => patch({ volunteersCount })}
            onChangePolygraphy={(polygraphy) => patch({ polygraphy })}
            onResult={setExtrasQuote}
          />
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start" aria-label={tr("Tanlovlar xulosasi", "Итог выбора", "Selection summary")}>
          <Card>
            <h2 className="text-base font-bold">{tr("Tanlovlaringiz", "Ваш выбор", "Your selection")}</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink2">{tr("Sana", "Даты", "Dates")}</dt>
                <dd className="tnum font-semibold">
                  {selectedIso ? bookingDatesLocalized(selectedIso, d.duration, lang) : tr("tanlanmagan", "не выбрано", "not selected")}
                </dd>
              </div>
              {d.timeSlot && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink2">{tr("Vaqt", "Время", "Time")}</dt>
                  <dd className="tnum font-semibold">{d.timeSlot}</dd>
                </div>
              )}
              {d.withHost && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink2">Host</dt>
                  <dd className="font-semibold text-brand">{tr("Host bilan", "С хостом", "With host")}</dd>
                </div>
              )}
              {setup > 0 && selectedIso && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink2">{tr("Montaj", "Монтаж", "Setup")}</dt>
                  <dd className="tnum font-semibold">{isoDateRange(addDaysIso(selectedIso, -setup), setup, lang)}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <dt className="text-ink2">{tr("Xonalar", "Номера", "Rooms")}</dt>
                <dd className="tnum font-semibold">
                  {roomsActive
                    ? `${d.rooms} (${rb ? `${rb.covered_rooms} ${tr("qoplandi", "покрыто", "covered")}` : tr("hisoblanmoqda", "расчёт", "calculating")})`
                    : tr("kerak emas", "не требуется", "not needed")}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink2">{tr("Stendlar", "Стенды", "Booths")}</dt>
                <dd className="tnum font-semibold">{expoActive ? `${d.std} + ${d.vip} VIP` : tr("kerak emas", "не требуется", "not needed")}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink2">{tr("Xizmatlar", "Услуги", "Services")}</dt>
                <dd className="tnum font-semibold">
                  {venue.addons.filter((a) => d.addonIds.includes(a.id) && !skipped(a)).length} {tr("ta", "шт.", "")}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink2">{tr("Volontyorlar", "Волонтёры", "Volunteers")}</dt>
                <dd className="tnum font-semibold">
                  {(d.volunteersCount ?? 0) > 0
                    ? `${d.volunteersCount} ${tr("ta", "чел.", "staff")}`
                    : tr("kerak emas", "не требуется", "not needed")}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink2">{tr("Poligrafiya", "Полиграфия", "Polygraphy")}</dt>
                <dd className="tnum font-semibold">
                  {d.polygraphy &&
                  d.polygraphy.banner_count + d.polygraphy.rollup_count + d.polygraphy.x_stand_count + d.polygraphy.delegate_pack_count > 0
                    ? `${d.polygraphy.banner_count + d.polygraphy.rollup_count + d.polygraphy.x_stand_count + d.polygraphy.delegate_pack_count} ${tr("dona", "шт.", "pcs")}`
                    : tr("kerak emas", "не требуется", "not needed")}
                </dd>
              </div>
            </dl>
            {rb && (
              <p className="mt-3 flex justify-between text-sm">
                <span className="text-ink2">{tr("Xonalar bloki", "Блок номеров", "Room block")}</span>
                <b className="tnum">{formatUZS(rb.total_room_block_cost, lang)}</b>
              </p>
            )}
            {expo && (
              <p className="mt-1 flex justify-between text-sm">
                <span className="text-ink2">{tr("Ekspo", "Экспо", "Expo")}</span>
                <b className="tnum">{formatUZS(expo.expo_cost, lang)}</b>
              </p>
            )}
            {extrasQuote && extrasQuote.volunteers_cost > 0 && (
              <p className="mt-1 flex justify-between text-sm">
                <span className="text-ink2">{tr("Volontyorlar", "Волонтёры", "Volunteers")}</span>
                <b className="tnum">{formatUZS(extrasQuote.volunteers_cost, lang)}</b>
              </p>
            )}
            {extrasQuote && extrasQuote.polygraphy_cost > 0 && (
              <p className="mt-1 flex justify-between text-sm">
                <span className="text-ink2">{tr("Poligrafiya", "Полиграфия", "Polygraphy")}</span>
                <b className="tnum">{formatUZS(extrasQuote.polygraphy_cost, lang)}</b>
              </p>
            )}
            {rb && rb.shortage > 0 && (
              <p role="alert" className="mt-3 rounded-xl bg-bad-bg p-3 text-xs font-semibold text-bad">
                {tr(`Xonalar yetishmaydi: ${rb.shortage} ta`, `Недостаточно номеров: ${rb.shortage}`, `Room shortage: ${rb.shortage}`)}
              </p>
            )}
            {expo && !expo.is_valid && (
              <p role="alert" className="mt-3 rounded-xl bg-bad-bg p-3 text-xs font-semibold text-bad">
                {tr("Ekspo limiti oshdi", "Превышен лимит экспо", "Expo limit exceeded")}
              </p>
            )}
            {blocked ? (
              <>
                <button type="button" disabled className={`${buttonPrimary} mt-4 w-full`} aria-describedby="next-note">
                  {tr("Yagona smetaga o‘tish", "К единой смете", "Continue to unified quote")}
                </button>
                <p id="next-note" className="mt-2 text-xs text-ink2">{blocked}</p>
              </>
            ) : (
              <>
                <Link to="/booking" className={`${buttonPrimary} mt-4 w-full`} aria-describedby="next-note">
                  {tr("Yagona smetaga o‘tish", "К единой смете", "Continue to unified quote")}
                </Link>
                <p id="next-note" className="mt-2 text-xs text-ink2">
                  {tr(
                    "Yagona smeta va narx keyingi sahifada backenddan hisoblanadi.",
                    "Единая смета и цена рассчитываются на сервере на следующем шаге.",
                    "Unified quote and total price are calculated by the backend on the next step.",
                  )}
                </p>
              </>
            )}
          </Card>
        </aside>
      </div>
    </div>
  );
}
