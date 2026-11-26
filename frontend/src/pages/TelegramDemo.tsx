import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError, contractHtmlUrl } from "../api/client";
import { demoDecideDispatch, getBookings, getDemoBotState } from "../api/endpoints";
import type { Booking, DemoBotState, Dispatch } from "../api/types";
import { IconCheck, IconClose, IconDocument, IconExternal, IconSend, IconShield, IconWarn } from "../components/Icons";
import { BookingStatus, DispatchStatus, getVendorLabel } from "../components/StatusBadge";
import { Badge, Card, ErrorBox, ProgressBar, Skeleton, buttonPrimary, buttonSecondary } from "../components/Ui";
import { useAsync } from "../hooks/useAsync";
import { useLiveUpdates } from "../hooks/useLiveUpdates";
import { bookingDatesLocalized, formatUZS } from "../lib/format";
import { useI18n } from "../state/i18n";

export default function TelegramDemoPage() {
  const { lang, tr } = useI18n();
  const [params, setParams] = useSearchParams();
  const bookingsQ = useAsync((s) => getBookings(s), []);
  const botQ = useAsync((s) => getDemoBotState(s), []);

  const [overrideBookings, setOverrideBookings] = useState<Booking[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [partnerRegionFilter, setPartnerRegionFilter] = useState<string>("all");
  const [partnerKindFilter, setPartnerKindFilter] = useState<string>("all");

  const reloadAll = () => {
    setOverrideBookings(null);
    bookingsQ.reload();
    botQ.reload();
  };

  useLiveUpdates(reloadAll);

  const bookings = overrideBookings ?? bookingsQ.data ?? [];
  const botState: DemoBotState | null = botQ.data ?? null;

  const reqBookingId = params.get("booking");
  const selectedBooking = useMemo(() => {
    if (!bookings.length) return null;
    if (reqBookingId) {
      const exact = bookings.find((b) => b.id === reqBookingId);
      if (exact) return exact;
    }
    return bookings.find((b) => b.status === "pending" || b.status === "partial") ?? bookings[0];
  }, [bookings, reqBookingId]);

  useEffect(() => {
    if (selectedBooking && reqBookingId !== selectedBooking.id) {
      setParams({ booking: selectedBooking.id }, { replace: true });
    }
  }, [selectedBooking, reqBookingId, setParams]);

  const handleDecision = async (disp: Dispatch, decision: "approved" | "rejected") => {
    if (busyId) return;
    setBusyId(disp.id);
    setNotice(null);
    try {
      const res = await demoDecideDispatch(disp.id, decision);
      setOverrideBookings((prev) => {
        const base = prev ?? bookingsQ.data ?? [];
        const exists = base.some((b) => b.id === res.booking.id);
        return exists ? base.map((b) => (b.id === res.booking.id ? res.booking : b)) : [res.booking, ...base];
      });
      setNotice({
        tone: decision === "approved" && res.booking.status !== "rejected" ? "ok" : "bad",
        text: `${disp.vendor_name}: ${res.message}`,
      });
    } catch (e) {
      setNotice({
        tone: "bad",
        text: e instanceof ApiError ? e.message : tr("Qaror yuborilmadi.", "Не удалось отправить решение.", "Failed to send decision."),
      });
    } finally {
      setBusyId(null);
    }
  };

  if (!bookingsQ.data && !bookingsQ.error) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-64" />)}
        </div>
      </div>
    );
  }

  if (bookingsQ.error && !bookings.length) {
    return <ErrorBox error={bookingsQ.error} onRetry={reloadAll} />;
  }

  const activeDisps = selectedBooking ? selectedBooking.dispatches.filter((d) => d.status !== "reassigned") : [];
  const approvedCount = activeDisps.filter((d) => d.status === "approved").length;
  const pct = activeDisps.length ? Math.round((approvedCount / activeDisps.length) * 100) : 0;
  const bookingClosed = selectedBooking ? ["rejected", "cancelled", "expired"].includes(selectedBooking.status) : false;
  const tgDeepLink =
    botState?.bot_username && selectedBooking
      ? `https://t.me/${botState.bot_username}?start=demo_${encodeURIComponent(selectedBooking.id)}`
      : botState?.bot_username
        ? `https://t.me/${botState.bot_username}?start=demo`
        : null;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand">
            {tr("JONLI HAMKORLAR BOTI", "ЖИВОЙ БОТ ПАРТНЁРОВ", "LIVE PARTNER BOT")}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">
            {tr("Telegram Bot — Jonli Hamkorlar Rejimi", "Telegram Бот — Живой режим партнёров", "Telegram Bot — Live Partner Console")}
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-ink2">
            {tr(
              "Har bir hamkor (Zal, Mehmonxona, Keytering, Transport, Volontyorlar, Poligrafiya) Telegramda faqat o‘z qismi va summasini ko‘radi. Shu yerdan yoki telefondagi botdan tasdiqlab/rad eting — bron, kalendar va shartnoma real vaqtda yangilanadi.",
              "Каждый партнёр (Зал, Отель, Кейтеринг, Транспорт, Волонтёры, Полиграфия) видит в Telegram только свою часть и сумму. Подтверждайте или отклоняйте здесь либо в телефоне — всё синхронизируется в реальном времени.",
              "Each partner sees only their scope and payout. Approve or decline right here or inside Telegram — bookings, calendar locks, and contracts sync in real time.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {tgDeepLink && (
            <a href={tgDeepLink} target="_blank" rel="noreferrer" className={`${buttonPrimary} text-xs`}>
              <IconSend className="h-4 w-4" />
              {tr(`@${botState?.bot_username} da ochish`, `Открыть @${botState?.bot_username}`, `Open @${botState?.bot_username}`)}
              <IconExternal className="h-3.5 w-3.5" />
            </a>
          )}
          <Link to="/venues" className={`${buttonSecondary} text-xs`}>
            {tr("+ Yangi tadbir yaratish", "+ Новое событие", "+ New event")}
          </Link>
        </div>
      </header>

      {/* Bron tanlash paneli */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ink2">
              {tr("Tadbir / bronni tanlang", "Выберите мероприятие / бронь", "Select booking")}
            </p>
            <div className="mt-2 flex flex-wrap gap-2" role="tablist" aria-label={tr("Bronlar ro‘yxati", "Список броней", "Bookings list")}>
              {bookings.map((b) => {
                const active = selectedBooking?.id === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setNotice(null);
                      setParams({ booking: b.id });
                    }}
                    className={`flex min-h-10 items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? "border-brand bg-peach text-brand"
                        : "border-line bg-page text-ink2 hover:border-copper/50 hover:text-ink"
                    }`}
                  >
                    <span className="mono">{b.id}</span>
                    <span className="max-w-44 truncate">{b.event_title || b.venue_name}</span>
                    <BookingStatus status={b.status} />
                  </button>
                );
              })}
            </div>
          </div>

          {selectedBooking && (
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`/bookings/${selectedBooking.id}`} className={`${buttonSecondary} min-h-10 px-3 text-xs`}>
                {tr("Bron sahifasi", "Карточка брони", "Booking details")}
              </Link>
              <a
                href={contractHtmlUrl(selectedBooking.id)}
                target="_blank"
                rel="noreferrer"
                className={`${buttonSecondary} min-h-10 px-3 text-xs`}
              >
                <IconDocument className="h-4 w-4 text-brand" />
                {tr("Loyiha shartnoma (HTML)", "Проект договора (HTML)", "Draft Contract (HTML)")}
                <IconExternal className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </div>
      </Card>

      {notice && (
        <div
          role="status"
          className={`flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-semibold ${
            notice.tone === "ok"
              ? "border-ok/25 bg-ok-bg text-ok"
              : "border-bad/25 bg-bad-bg text-bad"
          }`}
        >
          {notice.tone === "ok" ? <IconCheck className="shrink-0" /> : <IconWarn className="shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {!selectedBooking && (
        <Card className="py-10 text-center">
          <h2 className="text-base font-bold">{tr("Hozircha bronlar yo‘q", "Пока нет бронирований", "No bookings yet")}</h2>
          <p className="mt-1 text-sm text-ink2">
            {tr("Avval tadbir yaratib bron yuboring — barcha hamkor xabarlari shu yerda jonli ko‘rinadi.", "Сначала создайте мероприятие и отправьте бронь.", "Create a booking first to watch live partner dispatches here.")}
          </p>
          <Link to="/venues" className={`${buttonPrimary} mt-4`}>
            {tr("Tadbir yaratish", "Создать событие", "Create event")}
          </Link>
        </Card>
      )}

      {selectedBooking && (
        <>
          {/* Umumiy bron progressi */}
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mono text-xs font-semibold text-ink2">{selectedBooking.id}</span>
                  <BookingStatus status={selectedBooking.status} />
                  {botState?.bot_username && (
                    <Badge tone="sand">@{botState.bot_username} · Live</Badge>
                  )}
                </div>
                <h2 className="mt-1 text-lg font-bold">{selectedBooking.event_title || selectedBooking.venue_name}</h2>
                <p className="mt-0.5 text-xs text-ink2">
                  <span className="tnum font-semibold text-ink">
                    {bookingDatesLocalized(selectedBooking.date_start, selectedBooking.duration_days, lang)}
                  </span>
                  {selectedBooking.time_slot ? ` · ${selectedBooking.time_slot}` : ""}
                  {selectedBooking.with_host ? ` · ${tr("Host bilan", "С хостом", "With host")}` : ""}
                  {" · "}
                  <span className="tnum font-semibold text-ink">{formatUZS(selectedBooking.total_price, lang)}</span>
                </p>
              </div>
              <div className="text-right">
                <p className="tnum text-sm font-bold text-ink" aria-live="polite">
                  {approvedCount} / {activeDisps.length} {tr("hamkor tasdiqladi", "партнёров подтвердили", "partners approved")}
                </p>
                <p className="text-xs text-ink2">
                  {selectedBooking.status === "approved"
                    ? tr("Sanalar band qilindi va yakuniy shartnoma tayyor", "Даты забронированы, договор готов", "Dates booked & contract ready")
                    : selectedBooking.status === "rejected"
                      ? tr("Bron bekor qilindi — barcha sanalar bo‘shatildi", "Бронь отменена — даты освобождены", "Cancelled — all dates freed")
                      : tr("Har bir hamkor chatidan Tasdiqlash yoki Rad etishni sinab ko‘ring", "Проверьте кнопки Подтвердить / Отклонить в чатах ниже", "Test Approve or Reject in the partner chats below")}
                </p>
              </div>
            </div>
            <div className="mt-3">
              <ProgressBar value={pct} tone={selectedBooking.status === "rejected" ? "copper" : pct === 100 ? "ok" : "copper"} />
            </div>
          </Card>

          {/* Har bir hamkor uchun alohida Telegram chat kartochkalari */}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label={tr("Hamkorlar Telegram chatlari", "Чаты партнёров в Telegram", "Partner Telegram chats")}>
            {selectedBooking.dispatches.map((d) => {
              const canDecide = d.status === "pending" && !bookingClosed;
              const isBusy = busyId === d.id;
              return (
                <article
                  key={d.id}
                  aria-label={`${d.vendor_name} Telegram`}
                  className={`flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm transition ${
                    d.status === "reassigned" ? "border-line/70 opacity-75" : "border-line"
                  }`}
                >
                  {/* Telegram Bot Chat Header */}
                  <div className="flex items-center justify-between gap-2 bg-espresso px-4 py-3 text-white">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-copper">
                          {getVendorLabel(d.vendor_type, lang)}
                        </span>
                        {d.is_backup && (
                          <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            {tr("Zaxira", "Резерв", "Backup")}
                          </span>
                        )}
                      </div>
                      <h3 className="truncate text-sm font-bold text-white">{d.vendor_name}</h3>
                    </div>
                    <DispatchStatus status={d.status} />
                  </div>

                  {/* Telegram Chat Canvas */}
                  <div className="flex flex-1 flex-col justify-between gap-3 bg-page p-4">
                    <div className="space-y-2.5">
                      {/* Bubble 1: So'rov xabari (xuddi BotService yuboradigan formatda) */}
                      <div className="rounded-2xl rounded-tl-sm border border-line bg-card p-3.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-brand">
                            {d.is_backup
                              ? tr(`Zaxira hamkor sifatida so‘rov #${selectedBooking.id}`, `Запрос как резерву #${selectedBooking.id}`, `Backup request #${selectedBooking.id}`)
                              : tr(`Yangi bron so‘rovi #${selectedBooking.id}`, `Новый запрос #${selectedBooking.id}`, `New booking request #${selectedBooking.id}`)}
                          </p>
                          <span className="mono text-[10px] text-ink2">{d.id}</span>
                        </div>
                        <dl className="mt-2 space-y-1 text-xs">
                          <div>
                            <dt className="inline text-ink2">{tr("Maydon", "Площадка", "Venue")}: </dt>
                            <dd className="inline font-medium text-ink">{selectedBooking.venue_name ?? "-"}</dd>
                          </div>
                          <div>
                            <dt className="inline text-ink2">{tr("Hamkor", "Партнёр", "Partner")}: </dt>
                            <dd className="inline font-medium text-ink">{d.vendor_name}</dd>
                          </div>
                          <div>
                            <dt className="inline text-ink2">{tr("Tafsilot", "Детали", "Scope")}: </dt>
                            <dd className="inline text-ink">{d.payload_summary}</dd>
                          </div>
                          <div className="pt-1">
                            <dt className="inline text-ink2">{tr("Summa", "Сумма", "Amount")}: </dt>
                            <dd className="tnum inline font-bold text-ink">{formatUZS(d.amount, lang)}</dd>
                          </div>
                        </dl>
                        <p className="mt-2.5 flex items-center gap-1.5 border-t border-line pt-2 text-[11px] text-ink2">
                          <IconShield className="h-3.5 w-3.5 shrink-0 text-copper" />
                          {tr(
                            "Faqat o‘z qismi va summasi ko‘rinadi (raqobatchilar va STIR yashirin)",
                            "Видны только своя часть и сумма (другие цены и ИНН скрыты)",
                            "Isolated view: other vendor prices and client INN are hidden",
                          )}
                        </p>
                      </div>

                      {/* Inline Keyboard (faqat kutilayotgan va faol bron uchun) */}
                      {canDecide && (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={Boolean(busyId)}
                            onClick={() => handleDecision(d, "approved")}
                            className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-ok px-3 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
                          >
                            <IconCheck className="h-3.5 w-3.5" />
                            {isBusy ? tr("Kutilmoqda...", "Подождите...", "Sending...") : tr("Tasdiqlash", "Подтвердить", "Approve")}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busyId)}
                            onClick={() => handleDecision(d, "rejected")}
                            className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-bad/30 bg-bad-bg px-3 py-2 text-xs font-semibold text-bad transition hover:bg-bad hover:text-white disabled:opacity-50"
                          >
                            <IconClose className="h-3.5 w-3.5" />
                            {tr("Band (Rad etish)", "Занято (Отклонить)", "Decline")}
                          </button>
                        </div>
                      )}

                      {/* Bubble 2: Qaror yoki Bekor qilish natijasi */}
                      {d.status === "approved" && (
                        <div className="rounded-2xl rounded-tr-sm border border-ok/25 bg-ok-bg px-3.5 py-2.5 text-xs text-ok">
                          <p className="font-semibold">{tr("Tasdiqlandi.", "Подтверждено.", "Approved.")}</p>
                        </div>
                      )}

                      {d.status === "reassigned" && (
                        <div className="rounded-2xl rounded-tr-sm border border-line bg-sand/70 px-3.5 py-2.5 text-xs text-ink2">
                          <p className="font-semibold text-ink">
                            {tr(
                              `Rad etildi -> Zaxira hamkorga yuborildi (${d.reassigned_to_id ?? ""})`,
                              `Отклонено -> Передано резервному партнёру (${d.reassigned_to_id ?? ""})`,
                              `Declined -> Reassigned to backup (${d.reassigned_to_id ?? ""})`,
                            )}
                          </p>
                        </div>
                      )}

                      {d.status === "rejected" && (
                        <div className="rounded-2xl rounded-tr-sm border border-bad/25 bg-bad-bg px-3.5 py-2.5 text-xs text-bad">
                          <p className="font-semibold">
                            {d.vendor_type === "venue"
                              ? tr(
                                  "Rad etildi. Boshqa bo‘sh zaxira zal qolmagani uchun bron bekor qilindi va sanalar bo‘shatildi.",
                                  "Отклонено. Свободных резервных залов не осталось, бронь отменена.",
                                  "Declined. No free backup venues remaining — booking cancelled.",
                                )
                              : tr(
                                  "Rad etildi. Boshqa zaxira hamkor qolmagani uchun bron bekor qilindi va sanalar bo‘shatildi.",
                                  "Отклонено. Других резервных партнёров нет, бронь отменена.",
                                  "Declined. No further backup partners available — booking cancelled.",
                                )}
                          </p>
                        </div>
                      )}

                      {d.status === "pending" && bookingClosed && (
                        <div className="rounded-2xl border border-bad/20 bg-bad-bg/70 px-3.5 py-2.5 text-xs text-bad">
                          <p className="font-semibold">
                            {tr(
                              `Bron #${selectedBooking.id} bekor qilindi. Bu buyurtma bo‘yicha ish kerak emas.`,
                              `Бронь #${selectedBooking.id} отменена. Работы по этому заказу не требуются.`,
                              `Booking #${selectedBooking.id} cancelled. No action required.`,
                            )}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Bubble 3: Hammasi tasdiqlagach barcha hamkorlarga boradigan Shartnoma */}
                    {selectedBooking.status === "approved" && d.status === "approved" && (
                      <div className="rounded-2xl border border-ok/30 bg-card p-3 text-xs">
                        <p className="font-bold text-ok">
                          {tr(
                            `Bron #${selectedBooking.id} BARCHA hamkorlar tomonidan tasdiqlandi!`,
                            `Бронь #${selectedBooking.id} подтверждена ВСЕМИ партнёрами!`,
                            `Booking #${selectedBooking.id} approved by ALL partners!`,
                          )}
                        </p>
                        <p className="mt-0.5 text-ink2">
                          {tr("Didox / E-IMZO loyiha shartnomasi tayyor.", "Проект договора Didox / ЭЦП готов.", "Didox / E-IMZO draft contract is ready.")}
                        </p>
                        <a
                          href={contractHtmlUrl(selectedBooking.id)}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-2 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-espresso px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                        >
                          <IconDocument className="h-3.5 w-3.5" />
                          {tr("Shartnomani ochish", "Открыть договор", "Open contract")}
                        </a>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {/* Barcha hamkorlar (asosiy va zaxira) ro'yxati */}
      {botState && botState.partners.length > 0 && (() => {
        const filteredPartners = botState.partners.filter((p) => {
          if (partnerRegionFilter !== "all" && p.region_key !== partnerRegionFilter) return false;
          if (partnerKindFilter !== "all" && p.kind !== partnerKindFilter) return false;
          return true;
        });
        const regionTabs = [
          { key: "all", label: tr("Barchasi", "Все", "All") },
          { key: "toshkent_city", label: tr("Toshkent", "Ташкент", "Tashkent") },
          { key: "samarqand", label: tr("Samarqand", "Самарканд", "Samarkand") },
          { key: "fargona", label: tr("Farg‘ona", "Фергана", "Fergana") },
          { key: "respublika", label: tr("Respublika", "Республика", "Nationwide") },
        ];
        const kindTabs = [
          { key: "all", label: tr("Barcha rollar", "Все роли", "All roles") },
          { key: "venue", label: tr("Zal", "Зал", "Venue") },
          { key: "hotel", label: tr("Mehmonxona", "Отель", "Hotel") },
          { key: "catering", label: tr("Keytering", "Кейтеринг", "Catering") },
          { key: "transport", label: tr("Transport", "Транспорт", "Transport") },
          { key: "expo_av", label: tr("Ekspo / AV", "Экспо / AV", "Expo / AV") },
          { key: "volunteers", label: tr("Volontyorlar", "Волонтёры", "Volunteers") },
          { key: "polygraphy", label: tr("Poligrafiya", "Полиграфия", "Polygraphy") },
        ];
        return (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold">
                {tr(
                  `Platformadagi barcha hamkorlar (${filteredPartners.length}/${botState.partners.length} ta · asosiy + zaxira)`,
                  `Все партнёры платформы (${filteredPartners.length}/${botState.partners.length} · основные + резерв)`,
                  `All platform partners (${filteredPartners.length}/${botState.partners.length} · primary + backup)`,
                )}
              </h2>
              <p className="mt-0.5 text-xs text-ink2">
                {tr(
                  "Toshkent, Samarqand va Farg‘ona bo‘yicha har bir rol (Zal, Mehmonxona, Keytering, Transport, Ekspo/AV, Volontyorlar, Poligrafiya) uchun 8 tadan hamkor — biri rad etsa, avtomatik keyingi zaxiraga o‘tadi.",
                  "По 8 партнёров для каждой роли в Ташкенте, Самарканде и Фергане — при отказе заказ автоматически переходит к следующему резерву.",
                  "8 partners per role across Tashkent, Samarkand, and Fergana — any decline automatically cascades to the next available backup.",
                )}
              </p>
            </div>
            <Badge tone="brand">{tr("Live Web + Bot", "Live Веб + Бот", "Live Web + Bot")}</Badge>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {regionTabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setPartnerRegionFilter(t.key)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  partnerRegionFilter === t.key
                    ? "border-brand bg-peach text-brand"
                    : "border-line bg-page text-ink2 hover:text-ink"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {kindTabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setPartnerKindFilter(t.key)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                  partnerKindFilter === t.key
                    ? "border-espresso bg-espresso text-white"
                    : "border-line bg-page text-ink2 hover:text-ink"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredPartners.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-page px-3 py-2 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-[10px] font-semibold uppercase text-ink2">{p.role_label}</p>
                    {p.is_backup && (
                      <Badge tone="gold" className="px-1.5 py-0 text-[10px]">
                        {tr("Zaxira", "Резерв", "Backup")}
                      </Badge>
                    )}
                  </div>
                  <p className="truncate font-semibold text-ink">{p.name}</p>
                </div>
                <Badge tone={p.linked ? "ok" : "sand"}>
                  {p.linked ? tr("TG ulangan", "TG подключён", "TG linked") : tr("Live Demo", "Live Демо", "Live Demo")}
                </Badge>
              </div>
            ))}
          </div>
        </Card>
        );
      })()}
    </div>
  );
}
