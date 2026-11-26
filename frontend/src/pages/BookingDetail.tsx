import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { ApiError, contractHtmlUrl } from "../api/client";
import {
  cancelBooking,
  createChangeOrder,
  getBooking,
  getBookingTimeline,
  getCancellationQuote,
  getRoomingList,
  issueInvoiceForBooking,
  listChangeOrders,
  listCounterOffers,
  listInvoiceMilestones,
  listInvoices,
  resolveChangeOrder,
  respondCounterOffer,
  uploadRoomingList,
} from "../api/endpoints";
import type {
  BookingEvent,
  CancellationQuote,
  ChangeOrder,
  CounterOffer,
  Invoice,
  PaymentMilestone,
  RoomingGuestIn,
  RoomingListResponse,
} from "../api/types";
import {
  IconBack,
  IconCheck,
  IconClock,
  IconDocument,
  IconExternal,
  IconPlus,
  IconSend,
  IconUpload,
  IconWarn,
} from "../components/Icons";
import {
  BookingStatus,
  ChangeOrderStatus,
  CounterOfferStatus,
  DispatchStatus,
  InvoiceStatus,
  MilestoneStatus,
  getVendorLabel,
} from "../components/StatusBadge";
import {
  Badge,
  Card,
  ErrorBox,
  Field,
  ProgressBar,
  Skeleton,
  Tabs,
  buttonEspresso,
  buttonPrimary,
  buttonSecondary,
  fieldClass,
} from "../components/Ui";
import { useAsync } from "../hooks/useAsync";
import { useLiveUpdates } from "../hooks/useLiveUpdates";
import { bookingDatesLocalized, formatUZS } from "../lib/format";
import { useAuth } from "../state/auth";
import { useI18n } from "../state/i18n";

type TabId = "dispatches" | "offers" | "finance" | "changes" | "rooming" | "timeline";

function statusHint(status: string, tr: (uz: string, ru: string, en: string) => string): string {
  switch (status) {
    case "pending":
      return tr(
        "Hamkorlar Telegram orqali javob bermoqda. Hammasi tasdiqlagach, sanalar sizga band bo‘ladi.",
        "Партнёры отвечают в Telegram. После подтверждения всеми стороны даты будут закреплены за вами.",
        "Partners are replying via Telegram. Dates will lock for you once all approve.",
      );
    case "partial":
      return tr(
        "Ba‘zi hamkorlar tasdiqladi. Qolganlarining javobi kutilmoqda.",
        "Часть партнёров подтвердила. Ожидаются ответы остальных.",
        "Some partners have confirmed. Waiting for the rest.",
      );
    case "approved":
      return tr(
        "Barcha hamkorlar tasdiqladi: sanalar sizga band qilindi.",
        "Все партнёры подтвердили: даты закреплены за вами.",
        "All partners confirmed: the dates are reserved for you.",
      );
    case "rejected":
      return tr(
        "Bron bekor qilindi (zal yoki zaxirasiz hamkor rad etdi). Sanalar va xonalar bo‘shatildi.",
        "Бронь отменена (площадка или партнёр без замены отклонили). Даты и номера освобождены.",
        "Booking rejected (venue or non-backed partner declined). Dates and rooms released.",
      );
    case "cancelled":
      return tr("Bron tashkilotchi tomonidan bekor qilindi.", "Бронь отменена организатором.", "Booking cancelled by organizer.");
    case "expired":
      return tr(
        "48 soatlik band muddati tugagani sababli bron avtomatik yopildi.",
        "Бронь автоматически закрыта по истечении 48-часового срока удержания.",
        "Booking closed automatically after the 48-hour hold expired.",
      );
    default:
      return "";
  }
}

/** CSV/satr matnini delegatlar ro'yxatiga ajratadi: "F.I.Sh., Pasport, single|twin|vip, standard|halal|vegetarian" */
export function parseRoomingCsv(raw: string): RoomingGuestIn[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = "", passport = "", room = "single", diet = "standard"] = line.split(/[;,|]/).map((s) => s.trim());
      const rt = (["single", "twin", "vip"].includes(room.toLowerCase()) ? room.toLowerCase() : "single") as
        | "single"
        | "twin"
        | "vip";
      const dt = (["standard", "halal", "vegetarian"].includes(diet.toLowerCase()) ? diet.toLowerCase() : "standard") as
        | "standard"
        | "halal"
        | "vegetarian";
      return { full_name: name, passport_masked: passport, room_type: rt, dietary: dt };
    })
    .filter((g) => g.full_name.length >= 2);
}

export default function BookingDetailPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const { lang, tr } = useI18n();
  const created = Boolean((useLocation().state as { created?: boolean } | null)?.created);
  const q = useAsync((s) => getBooking(id, s), [id]);
  useLiveUpdates(q.reload);

  const [tab, setTab] = useState<TabId>("dispatches");

  // Lazy-loaded tab data (initial paint keeps zero unnecessary network calls)
  const [offers, setOffers] = useState<CounterOffer[] | null>(null);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [invoiceLoaded, setInvoiceLoaded] = useState(false);
  const [milestones, setMilestones] = useState<PaymentMilestone[]>([]);
  const [changes, setChanges] = useState<ChangeOrder[] | null>(null);
  const [rooming, setRooming] = useState<RoomingListResponse | null>(null);
  const [timeline, setTimeline] = useState<BookingEvent[] | null>(null);
  const [cancelQuote, setCancelQuote] = useState<CancellationQuote | null>(null);

  const [tabBusy, setTabBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tabErr, setTabErr] = useState<string | null>(null);

  // Forms state
  const [coTitle, setCoTitle] = useState("");
  const [coRooms, setCoRooms] = useState(10);
  const [coAddon, setCoAddon] = useState(0);
  const [csvText, setCsvText] = useState("");
  const [cancelReason, setCancelReason] = useState("");

  const loadTabData = useCallback(
    async (target: TabId) => {
      if (!id) return;
      setTabErr(null);
      setTabBusy(true);
      try {
        if (target === "offers") {
          setOffers(await listCounterOffers(id));
        } else if (target === "finance") {
          const all = await listInvoices();
          const inv = all.find((x) => x.booking_id === id) ?? null;
          setInvoice(inv);
          setInvoiceLoaded(true);
          setMilestones(inv ? await listInvoiceMilestones(inv.id) : []);
        } else if (target === "changes") {
          setChanges(await listChangeOrders(id));
        } else if (target === "rooming") {
          setRooming(await getRoomingList(id));
        } else if (target === "timeline") {
          const [tl, cq] = await Promise.all([
            getBookingTimeline(id),
            getCancellationQuote(id).catch(() => null),
          ]);
          setTimeline(tl);
          setCancelQuote(cq);
        }
      } catch (e) {
        setTabErr(e instanceof ApiError ? e.message : tr("Ma’lumot yuklashda xatolik.", "Ошибка загрузки данных.", "Failed to load data."));
      } finally {
        setTabBusy(false);
      }
    },
    [id, tr],
  );

  useEffect(() => {
    if (tab !== "dispatches") void loadTabData(tab);
  }, [tab, loadTabData]);

  if (q.error?.status === 404) {
    return (
      <Card className="text-center">
        <h1 className="text-lg font-bold">{tr("Bron topilmadi", "Бронь не найдена", "Booking not found")}</h1>
        <Link to="/bookings" className={`${buttonPrimary} mt-4`}>{tr("Bronlarga qaytish", "Назад к броням", "Back to bookings")}</Link>
      </Card>
    );
  }
  if (q.error && !q.data) return <ErrorBox error={q.error} onRetry={q.reload} />;
  const b = q.data;
  if (!b) return <Skeleton className="h-96" />;

  const active = b.dispatches.filter((d) => d.status !== "reassigned");
  const done = active.filter((d) => d.status === "approved").length;
  const pct = active.length ? Math.round((done / active.length) * 100) : 0;

  const handleOfferRespond = async (offerId: number, action: "accept" | "decline") => {
    setActionBusy(`offer-${offerId}-${action}`);
    setTabErr(null);
    setNotice(null);
    try {
      await respondCounterOffer(b.id, offerId, action);
      setNotice(
        action === "accept"
          ? tr("Qarshi taklif qabul qilindi: sana va summa atomik yangilandi.", "Встречное предложение принято: даты и сумма обновлены атомарно.", "Counter-offer accepted: dates and amount updated atomically.")
          : tr("Qarshi taklif rad etildi.", "Встречное предложение отклонено.", "Counter-offer declined."),
      );
      q.reload();
      await loadTabData("offers");
    } catch (e) {
      setTabErr(e instanceof ApiError ? e.message : tr("Qarorni saqlashda xatolik.", "Ошибка сохранения решения.", "Failed to save decision."));
    } finally {
      setActionBusy(null);
    }
  };

  const handleIssueInvoice = async () => {
    setActionBusy("issue-inv");
    setTabErr(null);
    try {
      const inv = await issueInvoiceForBooking(b.id);
      setInvoice(inv);
      setInvoiceLoaded(true);
      setMilestones(await listInvoiceMilestones(inv.id));
      setNotice(tr("Hisob-faktura va 30/50/20 to‘lov jadvali yaratildi.", "Счёт-фактура и график оплаты 30/50/20 созданы.", "Invoice and 30/50/20 payment schedule created."));
    } catch (e) {
      setTabErr(e instanceof ApiError ? e.message : tr("Invoys chiqarishda xatolik.", "Ошибка выставления счёта.", "Failed to issue invoice."));
    } finally {
      setActionBusy(null);
    }
  };

  const handleCreateChangeOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (coTitle.trim().length < 2) return setTabErr(tr("O‘zgartirish nomini kiriting.", "Укажите причину изменения.", "Enter a change reason."));
    setActionBusy("co-create");
    setTabErr(null);
    try {
      await createChangeOrder(b.id, {
        title: coTitle.trim(),
        extra_rooms: Math.max(0, coRooms),
        extra_addon_amount: Math.max(0, coAddon),
      });
      setCoTitle("");
      setCoRooms(0);
      setCoAddon(0);
      setNotice(tr("Change-Order yaratildi va farq serverda hisoblandi.", "Change-Order создан, дельта рассчитана на сервере.", "Change order created and delta computed on server."));
      await loadTabData("changes");
    } catch (err) {
      setTabErr(err instanceof ApiError ? err.message : tr("Change-Order yaratishda xatolik.", "Ошибка создания Change-Order.", "Failed to create change order."));
    } finally {
      setActionBusy(null);
    }
  };

  const handleResolveCo = async (coId: number, decision: "approved" | "rejected") => {
    setActionBusy(`co-${coId}-${decision}`);
    setTabErr(null);
    try {
      await resolveChangeOrder(coId, decision);
      setNotice(
        decision === "approved"
          ? tr("Change-Order tasdiqlandi va bron/invoys yangilandi.", "Change-Order утверждён, бронь и счёт обновлены.", "Change order approved; booking & invoice updated.")
          : tr("Change-Order rad etildi.", "Change-Order отклонён.", "Change order rejected."),
      );
      q.reload();
      await loadTabData("changes");
    } catch (err) {
      setTabErr(err instanceof ApiError ? err.message : tr("Qarorda xatolik.", "Ошибка при обработке решения.", "Failed to resolve decision."));
    } finally {
      setActionBusy(null);
    }
  };

  const handleUploadRooming = async (e: FormEvent) => {
    e.preventDefault();
    const guests = parseRoomingCsv(csvText);
    if (guests.length === 0) {
      setTabErr(
        tr(
          "Kamida 1 ta delegat kiriting (Namuna: Azizbek Tursunov, AA1234567, vip, halal).",
          "Добавьте хотя бы 1 делегата (Пример: Azizbek Tursunov, AA1234567, vip, halal).",
          "Enter at least 1 delegate (Example: Azizbek Tursunov, AA1234567, vip, halal).",
        ),
      );
      return;
    }
    setActionBusy("rooming-upload");
    setTabErr(null);
    try {
      const res = await uploadRoomingList(b.id, guests);
      setRooming(res);
      setCsvText("");
      setNotice(
        tr(
          `${res.total_guests} ta delegat yuklandi (${res.assigned_count ?? res.total_guests} tasi mehmonxonalarga taqsimlandi).`,
          `Загружено ${res.total_guests} делегатов (распределено по отелям: ${res.assigned_count ?? res.total_guests}).`,
          `${res.total_guests} delegates uploaded (${res.assigned_count ?? res.total_guests} assigned to hotels).`,
        ),
      );
    } catch (err) {
      setTabErr(err instanceof ApiError ? err.message : tr("Rooming List yuklashda xatolik.", "Ошибка загрузки Rooming List.", "Failed to upload rooming list."));
    } finally {
      setActionBusy(null);
    }
  };

  const handleCancelBooking = async (e: FormEvent) => {
    e.preventDefault();
    setActionBusy("cancel");
    setTabErr(null);
    try {
      await cancelBooking(b.id, cancelReason.trim() || tr("Tashkilotchi so‘rovi", "Запрос организатора", "Organizer request"));
      setNotice(tr("Bron bekor qilindi va band qilingan xonalar bo‘shatildi.", "Бронь отменена, зарезервированные номера освобождены.", "Booking cancelled and reserved rooms released."));
      q.reload();
      await loadTabData("timeline");
    } catch (err) {
      setTabErr(err instanceof ApiError ? err.message : tr("Bekor qilishda xatolik.", "Ошибка отмены.", "Failed to cancel booking."));
    } finally {
      setActionBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <Link to="/bookings" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-ink2 hover:text-ink">
        <IconBack /> {tr("Bronlar", "Брони", "Bookings")}
      </Link>

      {created && (
        <p role="status" className="flex items-start gap-2 rounded-2xl border border-ok/25 bg-ok-bg p-3.5 text-sm font-semibold text-ok">
          <IconCheck className="mt-0.5 shrink-0" />
          {tr("Bron yuborildi. Hamkorlarga Telegram orqali so‘rov ketdi.", "Бронь отправлена. Запросы ушли партнёрам в Telegram.", "Booking submitted. Dispatch requests sent via Telegram.")}
        </p>
      )}

      {notice && (
        <p role="status" className="flex items-start gap-2 rounded-2xl border border-ok/25 bg-ok-bg p-3.5 text-sm font-semibold text-ok">
          <IconCheck className="mt-0.5 shrink-0" />
          {notice}
        </p>
      )}

      {/* Command Header */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="tnum mono text-sm font-semibold text-brand">#{b.id}</p>
            {b.hold_type === "soft_hold" && (
              <Badge tone="gold">
                <IconClock className="h-3 w-3" /> {tr("48s Soft Hold", "48ч Soft Hold", "48h Soft Hold")}
              </Badge>
            )}
            {b.is_route && <Badge tone="brand">{tr("Ko‘p shaharlik Roadshow", "Мультигородской Roadshow", "Multi-city Roadshow")}</Badge>}
          </div>
          <h1 className="mt-1 text-2xl font-bold text-ink">{b.event_title || b.venue_name || b.venue_id}</h1>
          <p className="mt-1 text-sm text-ink2">
            <span className="tnum font-semibold text-ink">
              {bookingDatesLocalized(b.date_start, b.duration_days, lang)}
              {b.time_slot ? ` · ${b.time_slot}` : ""}
              {b.with_host ? ` · ${tr("Host bilan", "С хостом", "With host")}` : ""}
            </span>{" "}
            · {b.org_name} ({tr("STIR", "ИНН", "INN")}: <span className="mono">{b.org_inn}</span>)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <BookingStatus status={b.status} />
          <Link to={`/telegram-bot?booking=${b.id}`} className={`${buttonPrimary} min-h-10 px-3.5 text-xs`}>
            <IconSend className="h-4 w-4" /> {tr("Telegram Bot (Live)", "Telegram Бот (Live)", "Telegram Bot (Live)")}
          </Link>
          <a href={contractHtmlUrl(b.id)} target="_blank" rel="noreferrer" className={`${buttonSecondary} min-h-10 px-3.5 text-xs`}>
            <IconDocument className="h-4 w-4 text-brand" /> {tr("Shartnoma (HTML)", "Договор (HTML)", "Contract (HTML)")} <IconExternal className="h-3.5 w-3.5" />
          </a>
        </div>
      </header>

      {/* 6 Operational Tabs */}
      <Tabs<TabId>
        label={tr("Bron boshqaruv bo‘limlari", "Разделы управления бронью", "Booking management tabs")}
        active={tab}
        onChange={(next) => {
          setNotice(null);
          setTab(next);
        }}
        items={[
          { id: "dispatches", label: tr("Hamkorlar", "Партнёры", "Partners"), count: active.length },
          { id: "offers", label: tr("Qarshi takliflar", "Встречные", "Counter-offers"), count: offers?.filter((o) => o.status === "pending").length },
          { id: "finance", label: tr("Moliya & 30/50/20", "Финансы 30/50/20", "Finance 30/50/20") },
          { id: "changes", label: "Change-Order", count: changes?.length },
          { id: "rooming", label: "Rooming List", count: rooming?.total_guests },
          { id: "timeline", label: tr("Tarix & Bekor qilish", "История и отмена", "Timeline & Cancel") },
        ]}
      />

      {tabErr && (
        <div role="alert" className="flex items-center gap-2 rounded-2xl border border-bad/25 bg-bad-bg px-4 py-3 text-sm font-semibold text-bad">
          <IconWarn className="shrink-0" /> {tabErr}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-5">
          {/* TAB 1: DISPATCHES */}
          {tab === "dispatches" && (
            <Card>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-bold">{tr("Hamkorlar javobi", "Ответы партнёров", "Partner responses")}</h2>
                <p className="tnum text-sm font-semibold text-ink2" aria-live="polite">
                  {done} / {active.length} {tr("tasdiqladi", "подтвердили", "confirmed")}
                </p>
              </div>
              <p className="mt-1 text-sm text-ink2" aria-live="polite">{statusHint(b.status, tr)}</p>
              <div className="mt-3"><ProgressBar value={pct} tone={pct === 100 ? "ok" : "copper"} /></div>

              <ul className="mt-4 divide-y divide-line" aria-label={tr("Hamkorlar", "Партнёры", "Partners")}>
                {b.dispatches.map((d) => (
                  <li key={d.id} className={`flex items-start justify-between gap-4 py-3.5 ${d.status === "reassigned" ? "opacity-55" : ""}`}>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase text-ink2">
                        {getVendorLabel(d.vendor_type, lang)}
                        {d.is_backup && tr(" · zaxira", " · резерв", " · backup")}
                      </p>
                      <p className="text-sm font-semibold text-ink">{d.vendor_name}</p>
                      <p className="text-xs text-ink2">{d.payload_summary}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <p className="tnum text-sm font-bold text-ink">{formatUZS(d.amount, lang)}</p>
                      <DispatchStatus status={d.status} />
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {/* TAB 2: COUNTER-OFFERS */}
          {tab === "offers" && (
            <Card>
              <h2 className="text-base font-bold">{tr("Hamkor qarshi takliflari (Counter-Offers)", "Встречные предложения (Counter-Offers)", "Partner Counter-Offers")}</h2>
              <p className="mt-1 text-xs text-ink2">
                {tr(
                  "Agar hamkor boshqa sana, zal yoki narx taklif qilsa, shu yerdan 1 klikda qabul qilishingiz mumkin — sana va xonalar atomik ko‘chiriladi.",
                  "Если партнёр предлагает другую дату, зал или цену, вы можете принять её в 1 клик — даты и номера обновятся атомарно.",
                  "If a partner proposes a different date, hall, or price, accept in 1 click — dates and rooms move atomically.",
                )}
              </p>
              {tabBusy && <Skeleton className="mt-4 h-32" />}
              {!tabBusy && offers && offers.length === 0 && (
                <p className="mt-4 rounded-xl bg-page p-5 text-center text-sm text-ink2">
                  {tr("Hozircha qarshi taklif kelmagan.", "Встречных предложений пока нет.", "No counter-offers yet.")}
                </p>
              )}
              {!tabBusy && offers && offers.length > 0 && (
                <ul className="mt-4 space-y-3" aria-label={tr("Qarshi takliflar", "Встречные предложения", "Counter-offers")}>
                  {offers.map((o) => (
                    <li key={o.id} className="rounded-2xl border border-line bg-page p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-ink">{o.partner_actor_label}</p>
                          <p className="mt-0.5 text-xs text-ink2">
                            {tr("Taklif qilingan summa", "Предложенная сумма", "Proposed amount")}: <b className="tnum text-ink">{formatUZS(o.proposed_amount, lang)}</b>
                            {o.proposed_date_start && <> · {tr("Yangi sana", "Новая дата", "New date")}: <b className="mono text-brand">{o.proposed_date_start}</b></>}
                            {o.proposed_space_name && <> · {tr("Zal", "Зал", "Hall")}: <b>{o.proposed_space_name}</b></>}
                          </p>
                          {o.note && <p className="mt-1.5 text-xs italic text-ink2">«{o.note}»</p>}
                        </div>
                        <CounterOfferStatus status={o.status} />
                      </div>
                      {o.status === "pending" && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={actionBusy !== null}
                            onClick={() => handleOfferRespond(o.id, "accept")}
                            className={`${buttonPrimary} min-h-9 px-4 text-xs`}
                          >
                            <IconCheck /> {actionBusy === `offer-${o.id}-accept` ? tr("Ko‘chirilmoqda…", "Перенос…", "Applying…") : tr("Qabul qilish (Atomik)", "Принять (Атомарно)", "Accept (Atomic)")}
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy !== null}
                            onClick={() => handleOfferRespond(o.id, "decline")}
                            className={`${buttonSecondary} min-h-9 px-4 text-xs`}
                          >
                            {tr("Rad etish", "Отклонить", "Decline")}
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {/* TAB 3: FINANCE & 30/50/20 MILESTONES */}
          {tab === "finance" && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold">{tr("Hisob-faktura & 30 / 50 / 20 Bosqichli To‘lovlar", "Счёт-фактура и этапная оплата 30 / 50 / 20", "Invoice & 30 / 50 / 20 Milestone Schedule")}</h2>
                  <p className="text-xs text-ink2">{tr("Yagona Didox EHF va bosqichma-bosqich to‘lov nazorati", "Единый ЭСФ Didox и поэтапный контроль платежей", "Unified Didox E-Invoice and milestone payment tracking")}</p>
                </div>
                {invoiceLoaded && !invoice && (
                  <button type="button" disabled={actionBusy === "issue-inv"} onClick={handleIssueInvoice} className={buttonPrimary}>
                    {actionBusy === "issue-inv" ? tr("Chiqarilmoqda…", "Выставление…", "Issuing…") : tr("Invoys chiqarish", "Выставить счёт", "Issue invoice")}
                  </button>
                )}
              </div>

              {tabBusy && <Skeleton className="mt-4 h-40" />}

              {!tabBusy && invoiceLoaded && !invoice && (
                <p className="mt-4 rounded-xl bg-page p-5 text-center text-sm text-ink2">
                  {tr(
                    "Ushbu bron uchun hali hisob-faktura yaratilmagan. «Invoys chiqarish» tugmasini bosing.",
                    "Для этой брони счёт-фактура ещё не создан. Нажмите «Выставить счёт».",
                    "No invoice has been issued for this booking yet. Click “Issue invoice”.",
                  )}
                </p>
              )}

              {!tabBusy && invoice && (
                <div className="mt-4 space-y-5">
                  <div className="grid gap-3 rounded-2xl border border-line bg-page p-4 sm:grid-cols-4">
                    <div>
                      <p className="text-[11px] font-semibold uppercase text-ink2">{tr("Invoys", "Счёт", "Invoice")}</p>
                      <p className="mono mt-1 text-sm font-bold text-ink">{invoice.id}</p>
                      <div className="mt-1"><InvoiceStatus status={invoice.status} /></div>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase text-ink2">{tr("Jami summa", "Общая сумма", "Total amount")}</p>
                      <p className="tnum mt-1 text-base font-bold text-ink">{formatUZS(invoice.total_amount, lang)}</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase text-ink2">{tr("To‘langan", "Оплачено", "Paid")}</p>
                      <p className="tnum mt-1 text-base font-bold text-ok">{formatUZS(invoice.paid_amount, lang)}</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase text-ink2">{tr("Qoldiq", "Остаток", "Balance due")}</p>
                      <p className="tnum mt-1 text-base font-bold text-brand">{formatUZS(invoice.balance_due, lang)}</p>
                    </div>
                  </div>

                  {milestones.length > 0 && (
                    <div>
                      <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-ink2">{tr("30 / 50 / 20 To‘lov grafigi", "График оплаты 30 / 50 / 20", "30 / 50 / 20 Payment schedule")}</p>
                      <div className="grid gap-3 sm:grid-cols-3">
                        {milestones.map((ms) => (
                          <div key={ms.id} className="rounded-2xl border border-line bg-card p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="mono text-xs font-bold text-brand">{ms.percent}%</span>
                              <MilestoneStatus status={ms.status} />
                            </div>
                            <p className="mt-2 text-xs font-semibold text-ink">{ms.label}</p>
                            <p className="tnum mt-1 text-base font-bold text-ink">{formatUZS(ms.amount, lang)}</p>
                            <p className="mono mt-1 text-[11px] text-ink2">{tr("Muddat", "Срок", "Due")}: {ms.due_at.slice(0, 10)}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {invoice.payments.length > 0 && (
                    <div>
                      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-ink2">{tr("Qayd etilgan to‘lovlar", "Проведённые платежи", "Recorded payments")}</p>
                      <ul className="divide-y divide-line rounded-xl border border-line bg-page px-3">
                        {invoice.payments.map((pm) => (
                          <li key={pm.id} className="flex items-center justify-between py-2.5 text-xs">
                            <div>
                              <span className="font-bold uppercase text-ink">{pm.provider}</span> · <span className="mono text-ink2">{pm.external_ref}</span>
                            </div>
                            <span className="tnum font-bold text-ok">{formatUZS(pm.amount, lang)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </Card>
          )}

          {/* TAB 4: CHANGE-ORDERS */}
          {tab === "changes" && (
            <div className="space-y-4">
              <Card>
                <h2 className="text-base font-bold">{tr("Yangi Change-Order (+Xona / +Xizmat)", "Новый Change-Order (+Номера / +Услуга)", "New Change Order (+Rooms / +Service)")}</h2>
                <p className="mt-1 text-xs text-ink2">
                  {tr(
                    "Tadbir yaqinlashganda delegat ko‘paysa, eski bronni buzmasdan qo‘shimcha xona yoki xizmat farqini qo‘shing.",
                    "Если перед событием число делегатов выросло, добавьте дельту по номерам или услугам без пересоздания брони.",
                    "If delegate count grows closer to the event, add incremental rooms or services without breaking the original booking.",
                  )}
                </p>
                <form onSubmit={handleCreateChangeOrder} className="mt-4 grid gap-3 sm:grid-cols-3" noValidate>
                  <Field label={tr("O‘zgartirish sababi", "Причина изменения", "Change reason")} htmlFor="co-title">
                    <input id="co-title" className={fieldClass} placeholder={tr("Masalan: +15 ta qo‘shimcha VIP delegat", "Например: +15 доп. VIP-делегатов", "e.g. +15 extra VIP delegates")} value={coTitle} onChange={(e) => setCoTitle(e.target.value)} />
                  </Field>
                  <Field label={tr("Qo‘shimcha xonalar", "Доп. номера", "Extra rooms")} htmlFor="co-rooms">
                    <input id="co-rooms" type="number" min={0} max={2000} className={`${fieldClass} tnum`} value={coRooms} onChange={(e) => setCoRooms(Math.max(0, Number(e.target.value) || 0))} />
                  </Field>
                  <Field label={tr("Qo‘shimcha xizmat (so‘m)", "Доп. услуга (сум)", "Extra service (UZS)")} htmlFor="co-addon">
                    <input id="co-addon" type="number" min={0} step={500000} className={`${fieldClass} tnum`} value={coAddon} onChange={(e) => setCoAddon(Math.max(0, Number(e.target.value) || 0))} />
                  </Field>
                  <div className="sm:col-span-3">
                    <button type="submit" disabled={actionBusy === "co-create"} className={buttonPrimary}>
                      <IconPlus /> {actionBusy === "co-create" ? tr("Yuborilmoqda…", "Отправка…", "Submitting…") : tr("Change-Order yuborish", "Отправить Change-Order", "Submit Change Order")}
                    </button>
                  </div>
                </form>
              </Card>

              <Card>
                <h3 className="text-sm font-bold">{tr("Change-Order tarixi", "История Change-Order", "Change Order history")}</h3>
                {tabBusy && <Skeleton className="mt-3 h-24" />}
                {!tabBusy && changes && changes.length === 0 && (
                  <p className="mt-3 text-xs text-ink2">{tr("Hali qo‘shimcha o‘zgartirish kiritilmagan.", "Дополнительных изменений пока нет.", "No change orders submitted yet.")}</p>
                )}
                {!tabBusy && changes && changes.length > 0 && (
                  <ul className="mt-3 space-y-2.5">
                    {changes.map((co) => (
                      <li key={co.id} className="rounded-xl border border-line bg-page p-3.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold text-ink">{co.title}</p>
                            <p className="mt-0.5 text-xs text-ink2">
                              +{co.extra_rooms} {tr("xona", "ном.", "rooms")} · +{formatUZS(co.extra_addon_amount, lang)} {tr("xizmat", "услуги", "services")} → {tr("Farq (QQS bilan)", "Дельта (с НДС)", "Delta (incl. VAT)")}:{" "}
                              <b className="tnum text-brand">{formatUZS(co.delta_total, lang)}</b>
                            </p>
                          </div>
                          <ChangeOrderStatus status={co.status} />
                        </div>
                        {user?.role === "admin" && co.status === "pending" && (
                          <div className="mt-3 flex gap-2">
                            <button type="button" disabled={actionBusy !== null} onClick={() => handleResolveCo(co.id, "approved")} className={`${buttonPrimary} min-h-9 px-3 text-xs`}>
                              {tr("Tasdiqlash", "Утвердить", "Approve")}
                            </button>
                            <button type="button" disabled={actionBusy !== null} onClick={() => handleResolveCo(co.id, "rejected")} className={`${buttonSecondary} min-h-9 px-3 text-xs`}>
                              {tr("Rad etish", "Отклонить", "Reject")}
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )}

          {/* TAB 5: ROOMING LIST */}
          {tab === "rooming" && (
            <div className="space-y-4">
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold">{tr("Delegatlar Rooming List (Avto-Taqsimot)", "Rooming List делегатов (Авто-распределение)", "Delegate Rooming List (Auto-Assignment)")}</h2>
                    <p className="text-xs text-ink2">
                      {tr(
                        "VIP delegatlar eng yaqin asosiy mehmonxonaga joylashtiriladi; har mehmonxona faqat o‘z ro‘yxatini ko‘radi.",
                        "VIP-делегаты размещаются в ближайшем основном отеле; каждый отель видит только свой список.",
                        "VIP delegates are assigned to the nearest primary hotel; each hotel sees only its own guest list.",
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCsvText(
                        "Azizbek Tursunov, AA1234567, vip, halal\nDilnoza Karimova, AD7654321, single, standard\nSardor Alimov, AB4455667, twin, vegetarian",
                      )
                    }
                    className={`${buttonSecondary} min-h-9 px-3 text-xs`}
                  >
                    {tr("Namuna to‘ldirish", "Заполнить пример", "Fill sample")}
                  </button>
                </div>

                <form onSubmit={handleUploadRooming} className="mt-3 space-y-3">
                  <Field
                    label={tr(
                      "Mehmonlar ro‘yxati (har qatorda: F.I.Sh., Pasport, single|twin|vip, standard|halal|vegetarian)",
                      "Список гостей (на строке: ФИО, Паспорт, single|twin|vip, standard|halal|vegetarian)",
                      "Guest list (per line: Full Name, Passport, single|twin|vip, standard|halal|vegetarian)",
                    )}
                    htmlFor="rm-csv"
                  >
                    <textarea
                      id="rm-csv"
                      rows={4}
                      className={`${fieldClass} py-2.5 font-mono text-xs`}
                      placeholder="Azizbek Tursunov, AA1234567, vip, halal"
                      value={csvText}
                      onChange={(e) => setCsvText(e.target.value)}
                    />
                  </Field>
                  <button type="submit" disabled={actionBusy === "rooming-upload"} className={buttonEspresso}>
                    <IconUpload /> {actionBusy === "rooming-upload" ? tr("Taqsimlanmoqda…", "Распределение…", "Assigning…") : tr("Yuklash va mehmonxonalarga taqsimlash", "Загрузить и распределить по отелям", "Upload & assign to hotels")}
                  </button>
                </form>
              </Card>

              <Card>
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold">{tr("Taqsimlangan ro‘yxat", "Распределённый список", "Assigned list")}</h3>
                  {rooming && <Badge tone="brand">{rooming.total_guests} {tr("delegat", "делегатов", "delegates")}</Badge>}
                </div>
                {tabBusy && <Skeleton className="mt-3 h-28" />}
                {!tabBusy && rooming && rooming.items.length === 0 && (
                  <p className="mt-3 text-xs text-ink2">{tr("Hali delegatlar ro‘yxati yuklanmagan.", "Список делегатов ещё не загружен.", "No delegate list uploaded yet.")}</p>
                )}
                {!tabBusy && rooming && rooming.items.length > 0 && (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-line text-[11px] uppercase text-ink2">
                          <th className="py-2 pr-3">{tr("Mehmon", "Гость", "Guest")}</th>
                          <th className="py-2 pr-3">{tr("Mehmonxona", "Отель", "Hotel")}</th>
                          <th className="py-2 pr-3">{tr("Xona", "Номер", "Room")}</th>
                          <th className="py-2 pr-3">{tr("Ovqatlanish", "Питание", "Dietary")}</th>
                          <th className="py-2">{tr("Sana", "Даты", "Dates")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {rooming.items.map((g) => (
                          <tr key={g.id}>
                            <td className="py-2.5 pr-3 font-semibold text-ink">
                              {g.full_name}
                              {g.passport_masked && <span className="mono block text-[11px] font-normal text-ink2">{g.passport_masked}</span>}
                            </td>
                            <td className="py-2.5 pr-3 font-medium text-brand">{g.hotel_name}</td>
                            <td className="py-2.5 pr-3 uppercase">{g.room_type}</td>
                            <td className="py-2.5 pr-3">{g.dietary}</td>
                            <td className="mono py-2.5 text-ink2">{g.check_in} → {g.check_out}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )}

          {/* TAB 6: TIMELINE & CANCELLATION POLICY CALCULATOR */}
          {tab === "timeline" && (
            <div className="space-y-4">
              {cancelQuote && b.status !== "cancelled" && b.status !== "rejected" && (
                <Card className="border-gold/40 bg-gold-bg/35">
                  <h2 className="text-base font-bold text-ink">
                    {tr("Bekor qilish kalkulyatori", "Калькулятор отмены", "Cancellation calculator")} ({cancelQuote.cancellation_terms})
                  </h2>
                  <p className="mt-1 text-xs text-ink2">{cancelQuote.policy_note}</p>
                  <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                    <div className="rounded-xl bg-card p-3">
                      <p className="text-[11px] uppercase text-ink2">{tr("Qaytariladigan naqd", "Возврат средств", "Cash refund")}</p>
                      <p className="tnum mt-0.5 text-base font-bold text-ok">{formatUZS(cancelQuote.cash_refundable_amount, lang)}</p>
                    </div>
                    <div className="rounded-xl bg-card p-3">
                      <p className="text-[11px] uppercase text-ink2">{tr("Jarima", "Штраф", "Penalty")} ({cancelQuote.cancellation_fee_pct}%)</p>
                      <p className="tnum mt-0.5 text-base font-bold text-bad">{formatUZS(cancelQuote.cancellation_fee_amount, lang)}</p>
                    </div>
                    <div className="rounded-xl bg-card p-3">
                      <p className="text-[11px] uppercase text-ink2">{tr("Sana ko‘chirish krediti", "Кредит переноса дат", "Reschedule credit")}</p>
                      <p className="tnum mt-0.5 text-base font-bold text-brand">{cancelQuote.reschedule_credit_pct}%</p>
                    </div>
                  </div>
                  <form onSubmit={handleCancelBooking} className="mt-4 flex flex-wrap items-end gap-2.5">
                    <div className="min-w-[220px] flex-1">
                      <Field label={tr("Bekor qilish sababi", "Причина отмены", "Cancellation reason")} htmlFor="cn-reason">
                        <input id="cn-reason" className={fieldClass} placeholder={tr("Sana ko‘chirildi…", "Даты перенесены…", "Dates moved…")} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
                      </Field>
                    </div>
                    <button type="submit" disabled={actionBusy === "cancel"} className="min-h-11 rounded-xl bg-bad px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
                      {actionBusy === "cancel" ? tr("Bekor qilinmoqda…", "Отмена…", "Cancelling…") : tr("Bronni bekor qilish", "Отменить бронь", "Cancel booking")}
                    </button>
                  </form>
                </Card>
              )}

              <Card>
                <h2 className="text-base font-bold">{tr("Audit va Hodisalar Tarixi", "Аудит и история событий", "Audit & Event Timeline")}</h2>
                {tabBusy && <Skeleton className="mt-3 h-32" />}
                {!tabBusy && timeline && timeline.length === 0 && (
                  <p className="mt-3 text-xs text-ink2">{tr("Hodisalar tarixi hali yozilmagan.", "События пока не зафиксированы.", "No timeline events recorded yet.")}</p>
                )}
                {!tabBusy && timeline && timeline.length > 0 && (
                  <ol className="mt-4 space-y-3 border-l-2 border-line pl-4">
                    {timeline.map((ev) => (
                      <li key={ev.id} className="relative">
                        <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-brand ring-4 ring-card" />
                        <p className="text-sm font-bold text-ink">{ev.title}</p>
                        <p className="mt-0.5 text-xs text-ink2">{ev.detail}</p>
                        <p className="mono mt-0.5 text-[11px] text-ink2">
                          {ev.actor_label} · {ev.created_at.slice(0, 19).replace("T", " ")}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </Card>
            </div>
          )}
        </div>

        {/* Sticky Financial Summary Card */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <Card>
            <h2 className="text-base font-bold">{tr("Hisob", "Итоговая смета", "Summary")}</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink2">{tr("Xizmatlar (QQSsiz)", "Услуги (без НДС)", "Services (excl. VAT)")}</dt>
                <dd className="tnum font-semibold">{formatUZS(b.subtotal, lang)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink2">{tr("QQS (12%)", "НДС (12%)", "VAT (12%)")}</dt>
                <dd className="tnum font-semibold">{formatUZS(b.vat_amount, lang)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2 font-bold">
                <dt>{tr("Jami", "Итого", "Total")}</dt>
                <dd className="tnum text-base text-brand">{formatUZS(b.total_price, lang)}</dd>
              </div>
              {b.platform_commission !== null && (
                <div className="flex justify-between text-xs text-ink2">
                  <dt>{tr("Platforma komissiyasi (admin)", "Комиссия платформы (админ)", "Platform fee (admin)")}</dt>
                  <dd className="tnum">{formatUZS(b.platform_commission, lang)}</dd>
                </div>
              )}
            </dl>
            <p className="mono mt-3 truncate rounded-xl bg-page px-3 py-2 text-[11px] text-ink2">
              {tr("Shartnoma xeshi", "Хэш договора", "Contract hash")}: {b.contract_hash.slice(0, 18)}…
            </p>
            <p className="mt-3 text-xs text-ink2">
              {tr(
                "QQS hisobi taxminiy: soliq tekshiruvidan o‘tmagan. Shartnoma HTML va 30/50/20 to‘lov grafigi «Moliya» bo‘limida mavjud.",
                "Расчёт НДС ориентировочный. Договор HTML и график 30/50/20 доступны во вкладке «Финансы».",
                "VAT estimate is indicative. HTML contract and 30/50/20 payment schedule are available in the Finance tab.",
              )}
            </p>
          </Card>
        </aside>
      </div>
    </div>
  );
}
