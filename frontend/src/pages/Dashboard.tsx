import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getBookings, getVenues } from "../api/endpoints";
import type { Booking } from "../api/types";
import { BriefAssistant } from "../components/BriefAssistant";
import {
  IconArea,
  IconArrow,
  IconBed,
  IconBell,
  IconBolt,
  IconBuilding,
  IconCalendar,
  IconCheck,
  IconClock,
  IconDocument,
  IconSpark,
  IconUsers,
} from "../components/Icons";
import { BookingStatus, getVendorLabel } from "../components/StatusBadge";
import {
  Badge,
  Card,
  ErrorBox,
  IconTile,
  ProgressBar,
  Skeleton,
  StatSparkCard,
  buttonPrimary,
} from "../components/Ui";
import { useAsync } from "../hooks/useAsync";
import { useLiveUpdates } from "../hooks/useLiveUpdates";
import { bookingDatesLocalized, dateRange, formatInt, formatUZS } from "../lib/format";
import { uzDate } from "../lib/greeting";
import { venuePhoto } from "../lib/venuePhoto";
import { useAuth } from "../state/auth";
import { useI18n, type Lang } from "../state/i18n";

export function kpis(bookings: Booking[]) {
  const active = bookings.filter((b) => b.status !== "rejected" && b.status !== "cancelled" && b.status !== "expired");
  const waiting = bookings.filter((b) => b.status === "pending" || b.status === "partial");
  const approved = bookings.filter((b) => b.status === "approved");
  const awaitedResponses = waiting.reduce((n, b) => n + b.dispatches.filter((d) => d.status === "pending").length, 0);
  return {
    active: active.length,
    approved: approved.length,
    waiting: waiting.length,
    awaitedResponses,
    approvedTotal: approved.reduce((s, b) => s + b.total_price, 0),
  };
}

function dispatchProgress(b: Booking): number {
  const active = b.dispatches.filter((d) => d.status !== "reassigned");
  if (active.length === 0) return b.status === "approved" ? 100 : 0;
  const ok = active.filter((d) => d.status === "approved").length;
  return Math.round((ok / active.length) * 100);
}

const MONTHS_SHORT: Record<Lang, string[]> = {
  uz: ["Yan", "Fev", "Mar", "Apr", "May", "Iyn", "Iyl", "Avg", "Sen", "Okt", "Noy", "Dek"],
  ru: ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

function datePill(iso: string, lang: Lang): { day: string; month: string } {
  const parts = iso.split("-");
  const m = Number(parts[1] ?? "12");
  const d = Number(parts[2] ?? "1");
  return {
    day: Number.isFinite(d) ? String(d) : "—",
    month: MONTHS_SHORT[lang][Math.max(0, Math.min(11, (Number.isFinite(m) ? m : 12) - 1))],
  };
}

interface FeedItem {
  id: string;
  bookingId: string;
  tone: "ok" | "gold" | "peach" | "info";
  title: string;
  subtitle: string;
  tag: string;
}

function buildActivityFeed(bookings: Booking[], lang: Lang): FeedItem[] {
  const tr = (uz: string, ru: string, en: string) => (lang === "ru" ? ru : lang === "en" ? en : uz);
  const items: FeedItem[] = [];
  for (const b of bookings.slice(0, 6)) {
    const label = b.event_title || b.venue_name || b.id;
    const approvedDisp = b.dispatches.find((d) => d.status === "approved");
    const pendingDisp = b.dispatches.find((d) => d.status === "pending");
    if (b.status === "approved") {
      items.push({
        id: `ok-${b.id}`,
        bookingId: b.id,
        tone: "ok",
        title: tr("Bron to‘liq tasdiqlandi", "Бронь полностью подтверждена", "Booking fully confirmed"),
        subtitle: `${label} · ${b.org_name}`,
        tag: tr("Tasdiqlandi", "Подтверждено", "Confirmed"),
      });
    } else if (pendingDisp) {
      items.push({
        id: `pend-${b.id}-${pendingDisp.id}`,
        bookingId: b.id,
        tone: "gold",
        title: tr(
          `${getVendorLabel(pendingDisp.vendor_type, lang)} javobi kutilmoqda`,
          `Ожидается ответ: ${getVendorLabel(pendingDisp.vendor_type, lang)}`,
          `Awaiting ${getVendorLabel(pendingDisp.vendor_type, lang)}`,
        ),
        subtitle: `${pendingDisp.vendor_name} · ${label}`,
        tag: tr("Kutilmoqda", "Ожидается", "Pending"),
      });
    }
    if (approvedDisp && b.status !== "approved") {
      items.push({
        id: `disp-${b.id}-${approvedDisp.id}`,
        bookingId: b.id,
        tone: "peach",
        title: tr(
          `${getVendorLabel(approvedDisp.vendor_type, lang)} tasdiqladi`,
          `Подтверждено: ${getVendorLabel(approvedDisp.vendor_type, lang)}`,
          `${getVendorLabel(approvedDisp.vendor_type, lang)} confirmed`,
        ),
        subtitle: `${approvedDisp.vendor_name} · ${label}`,
        tag: tr("Qabul qilindi", "Принято", "Accepted"),
      });
    }
    if (items.length >= 5) break;
  }
  return items.slice(0, 5);
}

const HERO_SLIDES = [
  "/venues/tashkent-ballroom.jpg",
  "/venues/caex-hall.jpg",
  "/venues/samarkand-congress.jpg",
  "/venues/amirsoy-retreat.jpg",
] as const;

export default function Dashboard() {
  const { lang, tr } = useI18n();
  const { user } = useAuth();
  const bookings = useAsync((s) => getBookings(s), []);
  const venues = useAsync((s) => getVenues({}, s), []);
  useLiveUpdates(bookings.reload);
  const [slideIdx, setSlideIdx] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setSlideIdx((i) => (i + 1) % HERO_SLIDES.length);
    }, 5000);
    return () => window.clearInterval(id);
  }, []);

  const list = bookings.data ?? [];
  const k = kpis(list);
  const nextFree = venues.data ? Math.min(...venues.data.items.map((v) => v.next_free_day ?? Infinity)) : null;
  const admin = user?.role === "admin";
  const today = uzDate(new Date(), lang);

  const urgentBookings = list.filter((b) => b.status === "pending" || b.status === "partial").slice(0, 4);
  const upcomingDeadlines = [...list]
    .filter((b) => b.status !== "rejected" && b.status !== "cancelled" && b.status !== "expired")
    .sort((a, b) => a.date_start.localeCompare(b.date_start))
    .slice(0, 4);
  const activityFeed = buildActivityFeed(list, lang);

  const categories = [
    { label: tr("Zallar", "Залы", "Venues"), sub: tr("Konferensiya", "Конференции", "Conference"), to: "/venues", icon: <IconBuilding /> },
    { label: tr("Keytering & Host", "Кейтеринг и хост", "Catering & Host"), sub: tr("Vaqtga mos", "По времени", "Time-matched"), to: "/venues", icon: <IconClock /> },
    { label: tr("Ekspo & kW", "Экспо и кВт", "Expo & kW"), sub: tr("Stendlar hisobi", "Расчёт стендов", "Booth sizing"), to: "/venues?format=Ko%E2%80%98rgazma+%26+Ekspo", icon: <IconBolt /> },
    { label: tr("Volontyor & Pechat", "Волонтёры и печать", "Staff & Print"), sub: tr("Jamoa va payok", "Команда и пакеты", "Crew & packs"), to: "/venues", icon: <IconSpark /> },
    { label: tr("Xona bloki", "Блок номеров", "Room Block"), sub: "Split Block", to: "/venues?format=Konferensiya+%26+Forum", icon: <IconBed /> },
    { label: tr("Didox & Shartnoma", "Didox и договоры", "Didox & Contracts"), sub: tr("B2B hujjatlar", "B2B документы", "B2B contracts"), to: "/documents", icon: <IconDocument /> },
  ];

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_308px] 2xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">
        <section className="card-elevated relative min-h-[214px] overflow-hidden rounded-[22px] bg-[#4C1F12] text-white">
          {HERO_SLIDES.map((src, idx) => (
            <img
              key={src}
              src={src}
              alt=""
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-0 right-0 h-full w-full object-cover object-center transition-opacity duration-1000 ease-in-out sm:w-[60%] ${
                idx === slideIdx ? "opacity-90" : "opacity-0"
              }`}
            />
          ))}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#4A1E11] via-[#682C18]/92 via-46% to-transparent" />
          <svg aria-hidden="true" viewBox="0 0 420 240" className="pointer-events-none absolute inset-y-0 left-[26%] hidden h-full w-[380px] opacity-25 md:block" fill="none">
            <circle cx="95" cy="120" r="145" stroke="#F6C8A5" strokeWidth="1" />
            <circle cx="115" cy="120" r="175" stroke="#F6C8A5" strokeWidth="0.9" />
            <circle cx="135" cy="120" r="205" stroke="#F6C8A5" strokeWidth="0.7" />
          </svg>

          <div className="relative z-10 flex h-full max-w-2xl flex-col justify-between px-6 py-7 sm:px-8 sm:py-8">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F2B88B]">{today} · KARVON B2B</p>
              <h1 className="mt-2 text-2xl font-bold leading-tight text-white sm:text-[32px]">
                {tr("KARVON — B2B Tadbir Konstruktori", "KARVON — B2B Конструктор событий", "KARVON — B2B Event Constructor")}
              </h1>
              <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-white/85">
                {tr(
                  "Zal, keytering (+ Host), stendlar, volontyorlar, poligrafiya va mehmonxona xonalarini bitta smetada yig‘ib Telegramdan tasdiq oling.",
                  "Соберите зал, кейтеринг (+ хост), стенды, волонтёров, полиграфию и номера в единой смете с подтверждением в Telegram.",
                  "Combine venue, catering (+ host), booths, volunteers, print, and hotel rooms into one quote with Telegram approval.",
                )}
              </p>
              <div className="mt-3.5 flex flex-wrap items-center gap-2 text-[11.5px] font-semibold text-white/90">
                <span className="rounded-lg bg-white/12 px-2.5 py-1">1. {tr("Zal tanlash", "Выбор зала", "Pick venue")}</span>
                <span aria-hidden="true" className="text-white/50">→</span>
                <span className="rounded-lg bg-white/12 px-2.5 py-1">2. {tr("Xizmatlar yig‘ish", "Сборка услуг", "Add services")}</span>
                <span aria-hidden="true" className="text-white/50">→</span>
                <span className="rounded-lg bg-white/12 px-2.5 py-1">3. {tr("Yagona smeta & Telegram", "Единая смета и Telegram", "Quote & Telegram")}</span>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Link to="/venues" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-6 text-sm font-bold text-espresso shadow-md transition hover:bg-peach">
                + {tr("Yangi tadbir yaratish", "Создать новое событие", "Create new event")} <IconArrow className="h-4 w-4" />
              </Link>
              <Link to="/bookings" className="inline-flex min-h-10 items-center rounded-full border border-white/25 bg-white/12 px-4 text-sm font-semibold text-white backdrop-blur-xs transition hover:bg-white/22">
                {admin ? tr("Barcha bronlar", "Все бронирования", "All bookings") : tr("Mening bronlarim", "Мои бронирования", "My bookings")}
              </Link>
            </div>
          </div>
        </section>

        {bookings.error && !bookings.data && <ErrorBox error={bookings.error} onRetry={bookings.reload} />}

        <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4" aria-label={tr("Ko‘rsatkichlar", "Показатели", "Metrics")}>
          {!bookings.data && !bookings.error ? (
            [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)
          ) : (
            <>
              <StatSparkCard
                icon={<IconCheck />}
                tone="peach"
                label={admin ? tr("Faol bronlar (hammasi)", "Активные брони (все)", "Active bookings (all)") : tr("Faol bronlar", "Активные брони", "Active bookings")}
                value={String(k.active)}
                hint={`${k.approved} ${tr("ta tasdiqlangan", "подтверждено", "confirmed")}`}
                sparkPath="M2 22 C18 18, 28 14, 44 16 C60 18, 70 8, 86 4"
              />
              <StatSparkCard
                icon={<IconUsers />}
                tone="gold"
                label={tr("Javob kutilmoqda", "Ожидает ответа", "Awaiting response")}
                value={String(k.waiting)}
                hint={
                  k.awaitedResponses
                    ? `${k.awaitedResponses} ${tr("ta hamkor javobi kutilmoqda", "ответов партнёров ожидается", "partner replies pending")}`
                    : tr("Kutilayotgan javob yo‘q", "Нет ожидающих ответов", "No pending replies")
                }
                sparkPath="M2 16 C18 14, 30 20, 48 14 C64 8, 74 12, 86 10"
              />
              <StatSparkCard
                icon={<IconArea />}
                tone="ok"
                label={tr("Tasdiqlangan summa", "Подтверждённая сумма", "Confirmed volume")}
                value={k.approvedTotal ? formatUZS(k.approvedTotal, lang) : formatUZS(0, lang)}
                hint={tr("QQS bilan (server hisobi)", "С НДС (расчёт сервера)", "Incl. VAT (server calc)")}
                sparkPath="M2 24 C20 22, 34 15, 52 12 C68 9, 76 5, 86 2"
              />
              <StatSparkCard
                icon={<IconBed />}
                tone="sand"
                label={tr("Eng yaqin bo‘sh sana", "Ближайшая дата", "Earliest free date")}
                value={nextFree !== null && Number.isFinite(nextFree) ? dateRange(nextFree, 1, lang) : venues.error ? "—" : "…"}
                hint={
                  venues.data
                    ? `${venues.data.total_venues} ${tr("ta maydon", "площ.", "venues")} · ${formatInt(venues.data.total_rooms)} ${tr("xona", "ном.", "rooms")}`
                    : tr("Katalog yuklanmoqda", "Загрузка каталога", "Loading catalog")
                }
                sparkPath="M2 18 C16 12, 32 18, 48 12 C64 6, 74 10, 86 6"
              />
            </>
          )}
        </div>

        <div className="grid gap-5 lg:grid-cols-12">
          <Card className="lg:col-span-7">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-ink">{tr("Oxirgi bronlar", "Последние бронирования", "Recent bookings")}</h2>
                <p className="text-xs text-ink2">{tr("Hamkorlar javobi real vaqtda yangilanadi", "Ответы партнёров обновляются в реальном времени", "Partner responses update in real time")}</p>
              </div>
              {list.length > 0 && (
                <Link to="/bookings" className="text-xs font-semibold text-brand hover:underline">
                  {tr("Hammasi →", "Все →", "View all →")}
                </Link>
              )}
            </div>

            {!bookings.data && !bookings.error && <Skeleton className="mt-4 h-44" />}
            {bookings.data && list.length === 0 && (
              <div className="mt-4 rounded-2xl border border-dashed border-line bg-page px-5 py-8 text-center">
                <p className="text-sm text-ink2">
                  {tr(
                    "Hali bron yo‘q. Quyidagi AI brif yordamchisiga tadbiringizni yozing yoki maydonlar katalogidan tanlang.",
                    "Пока нет бронирований. Опишите событие в ИИ-ассистенте ниже или выберите площадку в каталоге.",
                    "No bookings yet. Describe your event in the AI brief assistant below or pick a venue from the catalog.",
                  )}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                  <Link to="/venues" className={buttonPrimary}>{tr("Maydon tanlash", "Выбрать площадку", "Select venue")}</Link>
                </div>
              </div>
            )}

            {list.length > 0 && (
              <ul className="mt-4 space-y-3" aria-label={tr("Oxirgi bronlar", "Последние бронирования", "Recent bookings")}>
                {list.slice(0, 5).map((b) => {
                  const pct = dispatchProgress(b);
                  const pill = datePill(b.date_start, lang);
                  return (
                    <li key={b.id}>
                      <Link
                        to={`/bookings/${b.id}`}
                        className="group flex flex-col gap-3 rounded-2xl border border-line/90 bg-page/55 p-3 transition hover:border-copper/50 hover:bg-card sm:flex-row sm:items-center"
                      >
                        <div className="relative h-20 w-full shrink-0 overflow-hidden rounded-xl sm:w-[112px]">
                          <img src={venuePhoto(b.venue_id)} alt="" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
                          <div className="absolute bottom-1.5 left-1.5 rounded-lg bg-white/95 px-2 py-0.5 text-center leading-tight shadow-xs">
                            <p className="tnum text-xs font-bold text-ink">{pill.day}</p>
                            <p className="text-[9.5px] font-semibold uppercase text-ink2">{pill.month}</p>
                          </div>
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="truncate text-sm font-bold text-ink group-hover:text-brand">
                              {b.event_title || b.venue_name || b.venue_id}
                            </p>
                            <BookingStatus status={b.status} />
                          </div>
                          <p className="tnum mt-1 truncate text-xs text-ink2">
                            {bookingDatesLocalized(b.date_start, b.duration_days, lang)} · {b.org_name} · {formatUZS(b.total_price, lang)}
                          </p>
                          <div className="mt-2.5 flex items-center gap-2.5">
                            <div className="flex-1">
                              <ProgressBar value={pct} tone={pct === 100 ? "ok" : "copper"} />
                            </div>
                            <span className="tnum w-9 text-right text-[11px] font-bold text-ink2">{pct}%</span>
                          </div>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}

            {list.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2.5">
                <Link to="/venues" className={buttonPrimary}>{tr("Yangi tadbir", "Новое событие", "New event")}</Link>
              </div>
            )}
          </Card>

          <Card className="flex flex-col lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-ink">{tr("So‘nggi faoliyat", "Лента активности", "Activity feed")}</h2>
                <p className="text-xs text-ink2">{tr("Hamkor javoblari va bron oqimi", "Ответы партнёров и поток броней", "Partner replies & booking flow")}</p>
              </div>
              <Link to="/bookings" className="text-xs font-semibold text-brand hover:underline">
                {tr("Hammasi →", "Все →", "View all →")}
              </Link>
            </div>

            {activityFeed.length === 0 ? (
              <div className="mt-4 flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-page/60 p-6 text-center">
                <IconTile tone="peach" className="h-10 w-10"><IconBell /></IconTile>
                <p className="mt-3 text-xs font-semibold text-ink">{tr("Hozircha faoliyat yozuvlari yo‘q", "Пока нет записей активности", "No recent activity yet")}</p>
                <p className="mt-1 text-[11.5px] text-ink2">{tr("Bron yaratilganda hamkor javoblari real vaqtda shu yerda chiqadi.", "После создания брони ответы партнёров появятся здесь.", "Partner responses will appear here in real time.")}</p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-line/80">
                {activityFeed.map((ev) => (
                  <li key={ev.id} className="py-3 first:pt-1 last:pb-0">
                    <Link to={`/bookings/${ev.bookingId}`} className="group flex items-start gap-3">
                      <IconTile tone={ev.tone} className="mt-0.5 h-9 w-9 rounded-xl">
                        {ev.tone === "ok" ? <IconCheck /> : ev.tone === "gold" ? <IconClock /> : <IconBell />}
                      </IconTile>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-ink group-hover:text-brand">{ev.title}</p>
                        <p className="mt-0.5 truncate text-xs text-ink2">{ev.subtitle}</p>
                      </div>
                      <span className="shrink-0 text-[11px] font-medium text-ink2">{ev.tag}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <Card>
          <div className="mb-3.5 flex items-center justify-between">
            <h2 className="text-base font-bold text-ink">{tr("Xizmat va vositalar", "Сервисы и инструменты", "Services & Tools")}</h2>
            <Link to="/venues" className="text-xs font-semibold text-brand hover:underline">{tr("Barcha maydonlar →", "Все площадки →", "All venues →")}</Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
            {categories.map((c) => (
              <Link
                key={c.label}
                to={c.to}
                className="group flex flex-col items-center rounded-2xl border border-line/80 bg-page/75 px-2.5 py-4 text-center transition hover:-translate-y-0.5 hover:border-brand/40 hover:bg-card hover:shadow-xs"
              >
                <IconTile tone="peach" className="h-11 w-11 rounded-2xl transition group-hover:scale-105">{c.icon}</IconTile>
                <span className="mt-2.5 text-xs font-bold text-ink">{c.label}</span>
                <span className="mt-0.5 text-[11px] text-ink2">{c.sub}</span>
              </Link>
            ))}
          </div>
        </Card>

        <BriefAssistant />
      </div>

      <aside className="space-y-5 xl:sticky xl:top-[84px]">
        <Card>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">{tr("Kutilayotgan tasdiqlar", "Ожидают подтверждения", "Pending approvals")}</h2>
            <Badge tone={urgentBookings.length > 0 ? "gold" : "ok"}>{urgentBookings.length}</Badge>
          </div>
          {urgentBookings.length === 0 ? (
            <p className="mt-3 text-xs leading-relaxed text-ink2">
              {tr(
                "Hozircha hamkor javobi kutilayotgan faol so‘rov yo‘q. Yangi tadbir bron qilishingiz mumkin.",
                "Пока нет активных запросов, ожидающих ответа. Можно оформить новое мероприятие.",
                "No pending partner requests right now. Start a new event booking anytime.",
              )}
            </p>
          ) : (
            <ul className="mt-3.5 space-y-2.5">
              {urgentBookings.map((b) => {
                const pendingCount = b.dispatches.filter((d) => d.status === "pending").length;
                return (
                  <li key={b.id}>
                    <Link to={`/bookings/${b.id}`} className="flex items-start gap-3 rounded-xl border border-line/80 bg-page/65 p-3 transition hover:border-copper/50 hover:bg-card">
                      <IconTile tone="peach" className="h-9 w-9 rounded-full"><IconBell /></IconTile>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-ink">{b.event_title || b.venue_name || b.id}</p>
                        <p className="mt-0.5 text-[11px] text-ink2">
                          {pendingCount} {tr("ta hamkor kutilmoqda", "партнёров ожидается", "partners pending")}
                        </p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">{tr("Yaqin muddatlar", "Ближайшие сроки", "Next deadlines")}</h2>
            <Link to="/bookings" className="text-xs font-semibold text-brand hover:underline">{tr("Barchasi", "Все", "All")}</Link>
          </div>
          {upcomingDeadlines.length === 0 ? (
            <p className="mt-3 text-xs text-ink2">{tr("Rejalashtirilgan tadbir muddatlari hozircha yo‘q.", "Запланированных сроков пока нет.", "No upcoming deadlines yet.")}</p>
          ) : (
            <ul className="mt-3.5 space-y-2.5">
              {upcomingDeadlines.map((b) => (
                <li key={b.id}>
                  <Link to={`/bookings/${b.id}`} className="flex items-start gap-3 rounded-xl border border-line/80 bg-page/65 p-3 transition hover:border-copper/50 hover:bg-card">
                    <IconTile tone={b.status === "approved" ? "ok" : "gold"} className="h-9 w-9 rounded-xl">
                      <IconCalendar />
                    </IconTile>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-ink">{b.venue_name || b.id}</p>
                      <p className="tnum mt-0.5 text-[11px] text-ink2">
                        {bookingDatesLocalized(b.date_start, b.duration_days, lang)} · {b.org_name}
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </aside>
    </div>
  );
}
