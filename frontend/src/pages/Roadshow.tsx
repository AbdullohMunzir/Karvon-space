import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { createRouteBooking, getRegions, lookupInn, optimizeRoute } from "../api/endpoints";
import type { InnLookupResult, RouteResponse } from "../api/types";
import { IconCheck, IconClock, IconRoute, IconSpark, IconTruck, IconWarn } from "../components/Icons";
import {
  Badge,
  Card,
  ErrorBox,
  Field,
  PageHeader,
  Skeleton,
  buttonEspresso,
  buttonPrimary,
  buttonSecondary,
  fieldClass,
} from "../components/Ui";
import { useAsync } from "../hooks/useAsync";
import { dayLabel, formatInt, formatUZS } from "../lib/format";
import { formatCategoryLabel, useI18n } from "../state/i18n";

const FORMATS = ["Konferensiya & Forum", "Ko‘rgazma & Ekspo", "Korporativ Off-site & Roadshow"];

export default function RoadshowPage() {
  const navigate = useNavigate();
  const { lang, tr } = useI18n();
  const regionsQ = useAsync((s) => getRegions(s), []);
  const regions = regionsQ.data?.items ?? [];

  const [selectedRegions, setSelectedRegions] = useState<string[]>(["toshkent_city", "samarqand", "buxoro"]);
  const [eventFormat, setEventFormat] = useState(FORMATS[0]);
  const [delegates, setDelegates] = useState(180);
  const [startDay, setStartDay] = useState(15);
  const [durationDays, setDurationDays] = useState(1);
  const [roomsNeeded, setRoomsNeeded] = useState(90);

  const [route, setRoute] = useState<RouteResponse | null>(null);
  const [optBusy, setOptBusy] = useState(false);
  const [optErr, setOptErr] = useState<string | null>(null);

  // Atomic Route Booking Form
  const [eventTitle, setEventTitle] = useState("Milliy Korporativ Roadshow 2026");
  const [orgInn, setOrgInn] = useState("");
  const [orgName, setOrgName] = useState("");
  const [innMeta, setInnMeta] = useState<InnLookupResult | null>(null);
  const [innBusy, setInnBusy] = useState(false);
  const [bookBusy, setBookBusy] = useState(false);
  const [bookErr, setBookErr] = useState<string | null>(null);

  // Agar bazadagi hududlar boshqa kalitli bo'lsa (masalan unit test), mavjudlaridan 2 tasini tanlash
  useEffect(() => {
    if (regions.length === 0) return;
    const validKeys = new Set(regions.map((r) => r.key));
    const kept = selectedRegions.filter((k) => validKeys.has(k));
    if (kept.length < 2 && regions.length >= 2) {
      setSelectedRegions(regions.slice(0, Math.min(3, regions.length)).map((r) => r.key));
    }
  }, [regions]);

  const toggleRegion = (key: string) => {
    setSelectedRegions((prev) => {
      if (prev.includes(key)) return prev.length > 1 ? prev.filter((k) => k !== key) : prev;
      if (prev.length >= 8) return prev;
      return [...prev, key];
    });
  };

  const runOptimize = async (e?: FormEvent) => {
    e?.preventDefault();
    if (selectedRegions.length < 2) {
      setOptErr(tr("Roadshow uchun kamida 2 ta hudud tanlang.", "Для roadshow выберите минимум 2 региона.", "Select at least 2 regions for the roadshow."));
      return;
    }
    setOptBusy(true);
    setOptErr(null);
    setBookErr(null);
    try {
      const res = await optimizeRoute({
        regions: selectedRegions,
        event_format: eventFormat,
        delegates,
        start_day: startDay,
        duration_days: durationDays,
        rooms_needed: roomsNeeded,
      });
      setRoute(res);
    } catch (err) {
      setOptErr(err instanceof ApiError ? err.message : tr("Marshrutni hisoblashda xatolik.", "Ошибка расчёта маршрута.", "Failed to calculate route."));
    } finally {
      setOptBusy(false);
    }
  };

  const handleInnLookup = async () => {
    if (!/^\d{9}$/.test(orgInn)) {
      setBookErr(tr("STIR aniq 9 ta raqamdan iborat bo‘lishi kerak.", "ИНН должен состоять ровно из 9 цифр.", "Tax ID must be exactly 9 digits."));
      return;
    }
    setInnBusy(true);
    setBookErr(null);
    try {
      const res = await lookupInn(orgInn);
      setInnMeta(res);
      setOrgName(res.org_name);
    } catch (err) {
      setBookErr(err instanceof ApiError ? err.message : tr("STIR topilmadi.", "ИНН не найден.", "Tax ID not found."));
    } finally {
      setInnBusy(false);
    }
  };

  const submitAtomicBooking = async (e: FormEvent) => {
    e.preventDefault();
    if (!route || route.stops.length < 2) return;
    setBookErr(null);
    if (!/^\d{9}$/.test(orgInn)) return setBookErr("STIR aniq 9 ta raqam bo‘lishi kerak.");
    if (orgName.trim().length < 2) return setBookErr(tr("Kompaniya nomini kiriting.", "Введите название компании.", "Enter company name."));

    setBookBusy(true);
    try {
      const created = await createRouteBooking({
        org_name: orgName.trim(),
        org_inn: orgInn,
        event_title: eventTitle.trim() || null,
        delegates,
        stops: route.stops.map((s) => ({
          venue_id: s.venue_id,
          start_day: s.day ?? startDay,
          duration_days: s.duration_days,
          required_rooms: s.room_block?.required_rooms ?? roomsNeeded,
          addon_ids: [],
        })),
      });
      navigate(`/bookings/${created.id}`, { state: { created: true } });
    } catch (err) {
      setBookErr(err instanceof ApiError ? err.message : tr("Atomik marshrut bronida xatolik.", "Ошибка при создании атомарной брони маршрута.", "Atomic route booking failed."));
    } finally {
      setBookBusy(false);
    }
  };

  const formatOptLabel = (f: string) =>
    f === "Korporativ Off-site & Roadshow"
      ? tr("Korporativ Off-site & Roadshow", "Корпоративный выезд и Roadshow", "Corporate Off-site & Roadshow")
      : formatCategoryLabel(f, lang);

  const regionByKey = useMemo(() => new Map(regions.map((r) => [r.key, r])), [regions]);
  const stopCoords = useMemo(() => {
    if (!route) return [];
    return route.stops
      .map((s) => {
        const r = regionByKey.get(s.region_key);
        return r && r.map_x != null && r.map_y != null ? { step: s.step, x: r.map_x, y: r.map_y, name: s.region_name } : null;
      })
      .filter((x): x is { step: number; x: number; y: number; name: string } => x !== null);
  }, [route, regionByKey]);

  return (
    <div>
      <PageHeader
        eyebrow={tr("KO‘P SHAHARLIK ROADSHOW · ATOMIK MARSHRUT", "МУЛЬТИГОРОДСКОЙ ROADSHOW · АТОМАРНЫЙ МАРШРУТ", "MULTI-CITY ROADSHOW · ATOMIC ROUTE")}
        title={tr("2–8 Shaharlik Korporativ Roadshow", "Корпоративный Roadshow на 2–8 городов", "2–8 City Corporate Roadshow")}
        subtitle={tr(
          "O‘zbekiston bo‘ylab ketma-ket tadbirlarni masofa, yo‘l vaqti, Split Room Block va 12% QQS bilan optimallashtiring hamda bitta tranzaksiyada band qiling.",
          "Оптимизируйте серию мероприятий по Узбекистану с учётом расстояний, времени в пути, Split Room Block и НДС 12% и бронируйте в одной транзакции.",
          "Optimize sequential events across Uzbekistan with route distance, travel time, Split Room Blocks, and 12% VAT, and book in one atomic transaction.",
        )}
      />

      {regionsQ.error && !regionsQ.data && <ErrorBox error={regionsQ.error} onRetry={regionsQ.reload} />}

      <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        {/* Left: Interactive 14-Region Route Map & Parameters */}
        <div className="space-y-5">
          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-ink">
                  {tr("1. Hududlarni tanlang", "1. Выберите регионы", "1. Select regions")} ({selectedRegions.length}/8)
                </h2>
                <p className="text-xs text-ink2">
                  {tr(
                    "Xaritadan yoki pastdagi hudud tugmalaridan 2 tadan 8 tagacha shahar belgilang",
                    "Отметьте от 2 до 8 городов на карте или кнопками ниже",
                    "Pick 2 to 8 cities from the map or region buttons below",
                  )}
                </p>
              </div>
              <Badge tone="brand">{tr("Avto-optimallashtirish", "Авто-оптимизация", "Auto-optimize")}</Badge>
            </div>

            {!regionsQ.data ? (
              <Skeleton className="h-64" />
            ) : (
              <>
                <div className="rounded-2xl border border-line bg-page p-3">
                  <svg viewBox={regionsQ.data.view_box} role="group" aria-label={tr("Roadshow hududlar xaritasi", "Карта регионов Roadshow", "Roadshow regions map")} className="h-auto w-full">
                    {regions.map((r) => {
                      const on = selectedRegions.includes(r.key);
                      return (
                        <path
                          key={r.key}
                          d={r.polygon_svg ?? ""}
                          fill={on ? "#d98966" : "#efe9dd"}
                          stroke="#ffffff"
                          strokeWidth={1.3}
                          style={{ cursor: "pointer" }}
                          onClick={() => toggleRegion(r.key)}
                        />
                      );
                    })}

                    {/* Route Connection Path */}
                    {stopCoords.length >= 2 && (
                      <polyline
                        fill="none"
                        stroke="#341a12"
                        strokeWidth={2.5}
                        strokeDasharray="6 4"
                        points={stopCoords.map((p) => `${p.x},${p.y}`).join(" ")}
                      />
                    )}

                    {regions.map((r) => {
                      if (r.map_x == null || r.map_y == null) return null;
                      const on = selectedRegions.includes(r.key);
                      const stop = stopCoords.find((c) => c.name === r.name || regionByKey.get(r.key)?.map_x === c.x);
                      const { lx = 0, ly = 15 } = r.label;
                      return (
                        <g key={`pin-${r.key}`} pointerEvents="none">
                          <circle
                            cx={r.map_x}
                            cy={r.map_y}
                            r={on ? 8 : 4.5}
                            fill={on ? "#341a12" : "#b8522e"}
                            stroke="#fff"
                            strokeWidth={1.6}
                          />
                          {stop && (
                            <text x={r.map_x} y={r.map_y + 3.2} textAnchor="middle" fontSize={8.5} fontWeight={700} fill="#fff">
                              {stop.step}
                            </text>
                          )}
                          <text
                            x={r.map_x + lx}
                            y={r.map_y + ly}
                            textAnchor="middle"
                            fontSize={10.5}
                            fontWeight={on ? 700 : 500}
                            fill="#2b1610"
                            stroke="#fff"
                            strokeWidth={3}
                            paintOrder="stroke"
                          >
                            {r.name}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={tr("Hududlar ro‘yxati", "Список регионов", "Regions list")}>
                  {regions.map((r) => {
                    const on = selectedRegions.includes(r.key);
                    return (
                      <button
                        key={r.key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleRegion(r.key)}
                        className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                          on
                            ? "border-espresso bg-espresso text-white"
                            : "border-line bg-page text-ink2 hover:border-copper/50 hover:text-ink"
                        }`}
                      >
                        {r.name}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 text-base font-bold text-ink">{tr("2. Roadshow parametrlari", "2. Параметры Roadshow", "2. Roadshow parameters")}</h2>
            <form onSubmit={runOptimize} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label={tr("Format", "Формат", "Format")} htmlFor="rs-fmt">
                <select id="rs-fmt" className={fieldClass} value={eventFormat} onChange={(e) => setEventFormat(e.target.value)}>
                  {FORMATS.map((f) => <option key={f} value={f}>{formatOptLabel(f)}</option>)}
                </select>
              </Field>
              <Field label={tr("Delegatlar soni", "Кол-во делегатов", "Delegates")} htmlFor="rs-del">
                <input id="rs-del" type="number" min={10} max={50000} className={`${fieldClass} tnum`} value={delegates} onChange={(e) => setDelegates(Math.max(1, Number(e.target.value) || 1))} />
              </Field>
              <Field label={tr("Xonalar (har bekat)", "Номера (на город)", "Rooms (per stop)")} htmlFor="rs-rm">
                <input id="rs-rm" type="number" min={0} max={5000} className={`${fieldClass} tnum`} value={roomsNeeded} onChange={(e) => setRoomsNeeded(Math.max(0, Number(e.target.value) || 0))} />
              </Field>
              <Field label={tr("Boshlanish kuni (dekabr)", "День старта (декабрь)", "Start day (Dec)")} htmlFor="rs-day">
                <input id="rs-day" type="number" min={1} max={31} className={`${fieldClass} tnum`} value={startDay} onChange={(e) => setStartDay(Math.min(31, Math.max(1, Number(e.target.value) || 1)))} />
              </Field>
              <Field label={tr("Har shahar (kun)", "Дней в городе", "Days per city")} htmlFor="rs-dur">
                <input id="rs-dur" type="number" min={1} max={5} className={`${fieldClass} tnum`} value={durationDays} onChange={(e) => setDurationDays(Math.min(5, Math.max(1, Number(e.target.value) || 1)))} />
              </Field>
              <div className="flex items-end">
                <button type="submit" disabled={optBusy || selectedRegions.length < 2} className={`${buttonPrimary} w-full whitespace-nowrap px-3 text-xs`}>
                  <IconRoute className="shrink-0" /> {optBusy ? tr("Hisoblanmoqda…", "Расчёт…", "Calculating…") : tr("Hisoblash", "Рассчитать", "Optimize")}
                </button>
              </div>
            </form>
            {optErr && (
              <p role="alert" className="mt-3 flex items-center gap-2 rounded-xl bg-bad-bg px-3.5 py-2.5 text-sm font-semibold text-bad">
                <IconWarn /> {optErr}
              </p>
            )}
          </Card>
        </div>

        {/* Right: Optimized Itinerary + Atomic Route Checkout */}
        <div className="space-y-5">
          {!route && !optBusy && (
            <Card className="border-dashed py-12 text-center">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-peach text-brand">
                <IconRoute className="h-6 w-6" />
              </div>
              <h3 className="mt-4 text-base font-bold text-ink">{tr("Marshrut tayyor emas", "Маршрут ещё не построен", "Route not calculated yet")}</h3>
              <p className="mx-auto mt-1.5 max-w-sm text-sm text-ink2">
                {tr(
                  "Chap tomondan 2–8 ta hududni tanlang va «Hisoblash» tugmasini bosing. Server eng qisqa yo‘nalish va aniq smetani tuzadi.",
                  "Выберите от 2 до 8 регионов слева и нажмите «Рассчитать». Сервер построит оптимальный маршрут и смету.",
                  "Pick 2–8 regions on the left and click Optimize. The server calculates the shortest sequence and exact quote.",
                )}
              </p>
            </Card>
          )}

          {optBusy && <Skeleton className="h-96" />}

          {route && !optBusy && (
            <>
              <Card className="bg-espresso text-white">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-widest text-copper">
                    {tr("OPTIMALLASHTIRILGAN MARSHRUT", "ОПТИМИЗИРОВАННЫЙ МАРШРУТ", "OPTIMIZED ROUTE")}
                  </span>
                  <Badge tone={route.all_stops_available ? "ok" : "gold"}>
                    {route.all_stops_available
                      ? tr("Barcha bekatlar bo‘sh", "Все остановки свободны", "All stops available")
                      : tr("Ba’zi sanalar band", "Некоторые даты заняты", "Some dates busy")}
                  </Badge>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-3">
                  <div className="rounded-xl bg-white/8 p-3">
                    <p className="text-[10px] uppercase text-white/65">{tr("Jami masofa", "Дистанция", "Total distance")}</p>
                    <p className="tnum mt-1 text-lg font-bold">{formatInt(route.total_km)} km</p>
                  </div>
                  <div className="rounded-xl bg-white/8 p-3">
                    <p className="text-[10px] uppercase text-white/65">{tr("Delegat-kecha", "Делегато-ночи", "Delegate-nights")}</p>
                    <p className="tnum mt-1 text-lg font-bold">{formatInt(route.delegate_nights)}</p>
                  </div>
                  <div className="rounded-xl bg-white/8 p-3">
                    <p className="text-[10px] uppercase text-white/65">{tr("Bekatlar", "Остановки", "Stops")}</p>
                    <p className="tnum mt-1 text-lg font-bold">{route.stops.length} {tr("shahar", "гор.", "cities")}</p>
                  </div>
                </div>
                <div className="mt-4 space-y-1 border-t border-white/15 pt-4 text-xs">
                  <div className="flex justify-between text-white/75">
                    <span>{tr("Sof jami (QQSsiz)", "Итого без НДС", "Subtotal (excl. VAT)")}</span>
                    <span className="tnum font-semibold text-white">{formatUZS(route.subtotal, lang)}</span>
                  </div>
                  <div className="flex justify-between text-white/75">
                    <span>{tr("QQS (12%)", "НДС (12%)", "VAT (12%)")}</span>
                    <span className="tnum font-semibold text-white">{formatUZS(route.vat_amount, lang)}</span>
                  </div>
                  <div className="flex items-baseline justify-between pt-1.5 text-base font-bold">
                    <span>{tr("Yakuniy jami", "Итого с НДС", "Grand total")}</span>
                    <span className="tnum text-xl text-copper" data-testid="route-total">{formatUZS(route.total_with_vat, lang)}</span>
                  </div>
                </div>
                <p className="mt-2 text-[11px] text-white/65">{route.distance_note}</p>
              </Card>

              {/* Stop-by-Stop Itinerary */}
              <Card>
                <h2 className="text-base font-bold text-ink">{tr("Shaharlar ketma-ketligi", "Маршрут по городам", "City-by-city itinerary")}</h2>
                <ol className="mt-3 space-y-3" aria-label={tr("Roadshow bekatlari", "Остановки Roadshow", "Roadshow stops")}>
                  {route.stops.map((s) => (
                    <li key={`${s.step}-${s.venue_id}`} className="rounded-2xl border border-line bg-page p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5">
                          <span className="tnum grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-espresso text-xs font-bold text-white">
                            {s.step}
                          </span>
                          <div>
                            <p className="text-sm font-bold text-ink">{s.venue_name}</p>
                            <p className="text-xs text-ink2">
                              {s.region_name} · {s.day ? dayLabel(s.day, lang) : tr("Sana tanlanmagan", "Дата не выбрана", "No date selected")} ({s.duration_days}{" "}
                              {tr("kun", s.duration_days === 1 ? "день" : "дня", s.duration_days === 1 ? "day" : "days")})
                            </p>
                          </div>
                        </div>
                        <Badge tone={s.is_available ? "ok" : "bad"}>
                          {s.is_available ? tr("Bo‘sh", "Свободно", "Free") : tr("Band", "Занято", "Busy")}
                        </Badge>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-xs">
                        <span className="flex items-center gap-3 text-ink2">
                          {s.leg_km > 0 && (
                            <span className="inline-flex items-center gap-1">
                              <IconTruck className="h-3.5 w-3.5" /> {s.leg_km} km
                            </span>
                          )}
                          {s.travel_hours > 0 && (
                            <span className="inline-flex items-center gap-1">
                              <IconClock className="h-3.5 w-3.5" /> ~{s.travel_hours} {tr("soat", "ч", "h")}
                            </span>
                          )}
                          {s.room_block && s.room_block.required_rooms > 0 && (
                            <span>{tr("Xona", "Номера", "Rooms")}: {s.room_block.covered_rooms}/{s.room_block.required_rooms}</span>
                          )}
                        </span>
                        <span className="tnum font-bold text-ink">{formatUZS(s.stop_total, lang)}</span>
                      </div>

                      {s.warnings.length > 0 && (
                        <p className="mt-1.5 text-[11px] font-semibold text-gold">{s.warnings.join(" · ")}</p>
                      )}
                    </li>
                  ))}
                </ol>
              </Card>

              {/* Atomic Multi-City Booking Form */}
              <Card>
                <h2 className="text-base font-bold text-ink">{tr("3. Atomik marshrut bronini yuborish", "3. Атомарное бронирование маршрута", "3. Submit atomic route booking")}</h2>
                <p className="mt-1 text-xs text-ink2">
                  {tr(
                    `Barcha ${route.stops.length} ta shahar bitta PostgreSQL tranzaksiyasida band qilinadi — yarim qolgan buyurtma bo‘lmaydi.`,
                    `Все ${route.stops.length} городов бронируются в одной транзакции PostgreSQL — без частичных заказов.`,
                    `All ${route.stops.length} cities are booked in a single PostgreSQL transaction — zero partial failures.`,
                  )}
                </p>

                <form onSubmit={submitAtomicBooking} className="mt-4 space-y-3" noValidate>
                  <Field label={tr("Roadshow nomi", "Название Roadshow", "Roadshow title")} htmlFor="rs-title">
                    <input id="rs-title" className={fieldClass} value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} />
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-[150px_1fr]">
                    <Field label={tr("STIR (9 raqam)", "ИНН (9 цифр)", "Tax ID / INN (9 digits)")} htmlFor="rs-inn">
                      <input
                        id="rs-inn"
                        className={`${fieldClass} mono`}
                        inputMode="numeric"
                        placeholder="309482715"
                        value={orgInn}
                        onChange={(e) => setOrgInn(e.target.value.replace(/\D/g, "").slice(0, 9))}
                      />
                    </Field>
                    <Field label={tr("Kompaniya nomi", "Название компании", "Company name")} htmlFor="rs-org" hint={innMeta ? `MFO ${innMeta.mfo}` : undefined}>
                      <div className="flex gap-2">
                        <input id="rs-org" className={fieldClass} value={orgName} onChange={(e) => setOrgName(e.target.value)} />
                        <button type="button" onClick={handleInnLookup} disabled={innBusy || orgInn.length !== 9} className={`${buttonSecondary} shrink-0 px-3 text-xs`}>
                          <IconSpark className="h-3.5 w-3.5 text-brand" /> {innBusy ? "…" : tr("Topish", "Найти", "Find")}
                        </button>
                      </div>
                    </Field>
                  </div>

                  {bookErr && (
                    <p role="alert" className="flex items-center gap-2 rounded-xl bg-bad-bg px-3.5 py-2.5 text-sm font-semibold text-bad">
                      <IconWarn /> {bookErr}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={bookBusy || !route.all_stops_available || route.stops.length < 2}
                    className={`${buttonEspresso} w-full`}
                  >
                    <IconCheck />{" "}
                    {bookBusy
                      ? tr("Atomik bron yaratilmoqda…", "Создание атомарной брони…", "Creating atomic booking…")
                      : tr(
                          `Barcha ${route.stops.length} ta shaharni 1 tranzaksiyada bron qilish`,
                          `Забронировать все ${route.stops.length} городов в 1 транзакции`,
                          `Book all ${route.stops.length} cities in 1 transaction`,
                        )}
                  </button>
                </form>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
