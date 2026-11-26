import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../api/client";
import {
  createPartnerCounterOffer,
  decidePartnerDispatch,
  getPartnerCalendar,
  getPartnerMe,
  getPartnerRoomingList,
  getRegions,
  listPartnerDispatches,
  listPartnerPayouts,
  patchPartnerCalendar,
  submitPartnerApplication,
} from "../api/endpoints";
import type {
  PartnerDispatch,
  PartnerMe,
  PartnerPayout,
  Region,
  RoomingListResponse,
  VenueCalendarMonth,
} from "../api/types";
import {
  IconBuilding,
  IconCalendar,
  IconCheck,
  IconClose,
  IconHandshake,
  IconRefresh,
  IconSpark,
  IconUsers,
  IconWallet,
} from "../components/Icons";
import { BookingStatus, DispatchStatus, getVendorLabel } from "../components/StatusBadge";
import {
  Badge,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Modal,
  PageHeader,
  Skeleton,
  StatSparkCard,
  Tabs,
  buttonPrimary,
  buttonSecondary,
  fieldClass,
} from "../components/Ui";
import { formatUZS } from "../lib/format";
import { useAuth } from "../state/auth";
import { useI18n } from "../state/i18n";

export default function PartnerPortalPage() {
  const { user } = useAuth();
  const { lang, tr } = useI18n();
  const isPartner = user?.role === "partner";

  const [tab, setTab] = useState<"dispatches" | "calendar" | "payouts" | "rooming">("dispatches");
  const [me, setMe] = useState<PartnerMe | null>(null);
  const [dispatches, setDispatches] = useState<PartnerDispatch[]>([]);
  const [payouts, setPayouts] = useState<PartnerPayout[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Qarshi taklif modali
  const [coTarget, setCoTarget] = useState<PartnerDispatch | null>(null);
  const [coDate, setCoDate] = useState("");
  const [coSpace, setCoSpace] = useState("");
  const [coAmount, setCoAmount] = useState(0);
  const [coNote, setCoNote] = useState("");
  const [coBusy, setCoBusy] = useState(false);
  const [coErr, setCoErr] = useState<string | null>(null);

  // Kalendar
  const [selectedVenueId, setSelectedVenueId] = useState("");
  const [calendar, setCalendar] = useState<VenueCalendarMonth | null>(null);
  const [calBusy, setCalBusy] = useState(false);

  // Rooming List
  const [roomBookingId, setRoomBookingId] = useState("");
  const [rooming, setRooming] = useState<RoomingListResponse | null>(null);
  const [roomErr, setRoomErr] = useState<string | null>(null);
  const [roomBusy, setRoomBusy] = useState(false);

  // Tashkilotchi/Admin uchun "Hamkor bo'lish arizasi" formasi
  const [applyOpen, setApplyOpen] = useState(false);
  const [regions, setRegions] = useState<Region[]>([]);
  const [appForm, setAppForm] = useState({
    applicant_name: user?.full_name ?? "",
    email: "",
    phone: "+998 ",
    company_name: "",
    org_inn: "",
    entity_kind: "venue" as "venue" | "hotel" | "addon",
    region_key: "tashkent",
    city: "Toshkent",
    entity_name: "",
    capacity: 300,
    base_rooms: 0,
    price_per_day: 25_000_000,
    notes: "",
  });
  const [appBusy, setAppBusy] = useState(false);
  const [appErr, setAppErr] = useState<string | null>(null);
  const [appDone, setAppDone] = useState(false);

  const loadPartner = useCallback(async (signal?: AbortSignal) => {
    if (!isPartner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErr(null);
    try {
      const [m, d, p] = await Promise.all([
        getPartnerMe(signal),
        listPartnerDispatches(signal),
        listPartnerPayouts(signal),
      ]);
      setMe(m);
      setDispatches(d);
      setPayouts(p);
      const firstVenue = m.entities.find((e) => e.kind === "venue")?.id ?? "";
      setSelectedVenueId((prev) => prev || firstVenue);
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setErr(
          e instanceof ApiError
            ? e
            : new ApiError(0, "ERROR", tr("Hamkor ma’lumotlarini yuklab bo‘lmadi.", "Не удалось загрузить данные партнёра.", "Failed to load partner data.")),
        );
      }
    } finally {
      setLoading(false);
    }
  }, [isPartner, tr]);

  useEffect(() => {
    const ctl = new AbortController();
    void loadPartner(ctl.signal);
    return () => ctl.abort();
  }, [loadPartner]);

  useEffect(() => {
    if (!isPartner || !selectedVenueId || tab !== "calendar") return;
    const ctl = new AbortController();
    setCalBusy(true);
    getPartnerCalendar(selectedVenueId, undefined, ctl.signal)
      .then((c) => setCalendar(c))
      .catch(() => setCalendar(null))
      .finally(() => setCalBusy(false));
    return () => ctl.abort();
  }, [isPartner, selectedVenueId, tab]);

  const handleDecision = async (dispatchId: string, decision: "approved" | "rejected") => {
    setBusyId(dispatchId);
    setActionMsg(null);
    try {
      const res = await decidePartnerDispatch(dispatchId, decision);
      setActionMsg(res.message);
      setDispatches((prev) => prev.map((d) => (d.id === dispatchId ? res.dispatch : d)));
    } catch (e) {
      setActionMsg(e instanceof ApiError ? e.message : tr("Qaror saqlashda xatolik.", "Ошибка при сохранении решения.", "Failed to save decision."));
    } finally {
      setBusyId(null);
    }
  };

  const handleCounterOffer = async (e: FormEvent) => {
    e.preventDefault();
    if (!coTarget) return;
    setCoErr(null);
    if (coAmount <= 0) return setCoErr(tr("Taklif summasi 0 dan katta bo‘lsin.", "Сумма предложения должна быть больше 0.", "Proposed amount must exceed 0."));
    setCoBusy(true);
    try {
      await createPartnerCounterOffer(coTarget.id, {
        proposed_date_start: coDate.trim() || null,
        proposed_space_name: coSpace.trim() || null,
        proposed_amount: Math.round(coAmount),
        note: coNote.trim(),
      });
      setCoTarget(null);
      setActionMsg(
        tr(
          `Bron #${coTarget.booking_id} bo‘yicha qarshi taklif tashkilotchiga yuborildi.`,
          `Встречное предложение по брони #${coTarget.booking_id} отправлено организатору.`,
          `Counter-offer for booking #${coTarget.booking_id} sent to organizer.`,
        ),
      );
    } catch (e2) {
      setCoErr(e2 instanceof ApiError ? e2.message : tr("Qarshi taklif yuborishda xatolik.", "Ошибка отправки встречного предложения.", "Failed to send counter-offer."));
    } finally {
      setCoBusy(false);
    }
  };

  const toggleCalendarDay = async (date: string, currentStatus: string) => {
    if (!selectedVenueId || currentStatus === "booked" || currentStatus === "pending") return;
    const nextStatus = currentStatus === "blocked" ? "free" : "blocked";
    try {
      await patchPartnerCalendar(selectedVenueId, { date, status: nextStatus });
      const fresh = await getPartnerCalendar(selectedVenueId);
      setCalendar(fresh);
    } catch (e) {
      setActionMsg(e instanceof ApiError ? e.message : tr("Kalendarni yangilab bo‘lmadi.", "Не удалось обновить календарь.", "Failed to update calendar."));
    }
  };

  const loadRooming = async (bookingId: string) => {
    const clean = bookingId.trim();
    if (!clean) return;
    setRoomBookingId(clean);
    setRoomBusy(true);
    setRoomErr(null);
    try {
      const res = await getPartnerRoomingList(clean);
      setRooming(res);
    } catch (e) {
      setRooming(null);
      setRoomErr(e instanceof ApiError ? e.message : tr("Rooming list topilmadi.", "Rooming list не найден.", "Rooming list not found."));
    } finally {
      setRoomBusy(false);
    }
  };

  const openOnboardingModal = async () => {
    setApplyOpen(true);
    setAppErr(null);
    setAppDone(false);
    if (regions.length === 0) {
      try {
        const r = await getRegions();
        setRegions(r.items);
      } catch {
        /* mavjud default qoladi */
      }
    }
  };

  const submitOnboarding = async (e: FormEvent) => {
    e.preventDefault();
    setAppErr(null);
    if (!/^\d{9}$/.test(appForm.org_inn.trim())) return setAppErr(tr("STIR aniq 9 ta raqamdan iborat bo‘lishi kerak.", "ИНН должен состоять ровно из 9 цифр.", "Tax ID must be exactly 9 digits."));
    setAppBusy(true);
    try {
      await submitPartnerApplication({
        ...appForm,
        org_inn: appForm.org_inn.trim(),
        email: appForm.email.trim(),
      });
      setAppDone(true);
    } catch (e2) {
      setAppErr(e2 instanceof ApiError ? e2.message : tr("Ariza yuborishda xatolik.", "Ошибка при отправке заявки.", "Failed to submit application."));
    } finally {
      setAppBusy(false);
    }
  };

  if (!isPartner) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={tr("HAMKOR PORTALI", "ПОРТАЛ ПАРТНЁРА", "PARTNER PORTAL")}
          title={tr("Mehmonxona va Zal Hamkor Kabineti", "Кабинет отеля и площадки-партнёра", "Hotel & Venue Partner Portal")}
          subtitle={tr(
            "Hamkorlar uchun qat’iy izolyatsiyalangan ish maydoni — har bir zal yoki mehmonxona faqat o‘z buyurtmalari va to‘lovlarini ko‘radi.",
            "Строго изолированное рабочее пространство — каждый зал или отель видит только свои заявки и выплаты.",
            "Strictly isolated partner workspace — every venue or hotel sees only its own requests and payouts.",
          )}
          actions={
            <>
              <button type="button" onClick={() => void openOnboardingModal()} className={buttonPrimary}>
                <IconSpark /> {tr("Hamkor bo‘lish arizasi", "Заявка на партнёрство", "Apply as partner")}
              </button>
              {user?.role === "admin" && (
                <Link to="/admin" className={buttonSecondary}>{tr("Admin boshqaruviga o‘tish", "Перейти в админ-панель", "Go to Admin")}</Link>
              )}
            </>
          }
        />

        <EmptyState
          icon={<IconHandshake />}
          title={tr("Hamkor sessiyasi talab qilinadi", "Требуется сессия партнёра", "Partner session required")}
          description={tr(
            "Siz hozir tashkilotchi yoki administrator hisobida kirdingiz. Hamkor portalini sinash uchun Admin bo‘limidan hamkor hisobi yarating yoki yangi maydon arizasi yuboring.",
            "Вы вошли как организатор или администратор. Чтобы протестировать портал партнёра, создайте аккаунт партнёра в админке или отправьте заявку.",
            "You are signed in as an organizer or admin. Create a partner account in Admin or submit a partner application to test the portal.",
          )}
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <button type="button" onClick={() => void openOnboardingModal()} className={buttonPrimary}>
                {tr("Yangi hamkor arizasi yuborish", "Отправить заявку партнёра", "Submit partner application")}
              </button>
              {user?.role === "admin" && (
                <Link to="/admin" className={buttonSecondary}>{tr("Hamkor hisobi yaratish", "Создать аккаунт партнёра", "Create partner account")}</Link>
              )}
            </div>
          }
        />

        <Modal
          open={applyOpen}
          onClose={() => setApplyOpen(false)}
          title={tr("KARVON Hamkori bo‘lish arizasi", "Заявка на партнёрство в KARVON", "KARVON Partner Application")}
          subtitle={tr(
            "Ariza administrator tomonidan tasdiqlangach, veb kabinet va Telegram bot ulanish kodi yaratiladi.",
            "После подтверждения заявки администратором будут созданы веб-кабинет и код подключения Telegram-бота.",
            "Once approved by an admin, web portal access and Telegram bot pairing code are generated.",
          )}
          maxWidth="max-w-2xl"
        >
          {appDone ? (
            <div className="space-y-4 py-4 text-center">
              <p className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-ok-bg text-ok">
                <IconCheck className="h-6 w-6" />
              </p>
              <h3 className="text-base font-bold text-ink">{tr("Arizangiz qabul qilindi", "Ваша заявка принята", "Application received")}</h3>
              <p className="text-sm text-ink2">
                {tr(
                  "Admin bo‘limidagi «Hamkor arizalari» ro‘yxatida ko‘rishingiz va 1 klikda tasdiqlashingiz mumkin.",
                  "Вы можете просмотреть и одобрить заявку в 1 клик в разделе «Заявки партнёров» админ-панели.",
                  "Admins can review and approve it in 1 click inside the Admin partner applications tab.",
                )}
              </p>
              <div className="flex justify-center gap-2">
                <button type="button" onClick={() => setApplyOpen(false)} className={buttonSecondary}>{tr("Yopish", "Закрыть", "Close")}</button>
                {user?.role === "admin" && <Link to="/admin" className={buttonPrimary}>{tr("Admin bo‘limiga o‘tish", "В админ-панель", "Go to Admin")}</Link>}
              </div>
            </div>
          ) : (
            <form onSubmit={submitOnboarding} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={tr("Mas’ul shaxs", "Контактное лицо", "Contact person")} htmlFor="pa-name">
                  <input id="pa-name" required className={fieldClass} value={appForm.applicant_name} onChange={(e) => setAppForm({ ...appForm, applicant_name: e.target.value })} />
                </Field>
                <Field label="Email" htmlFor="pa-email">
                  <input id="pa-email" type="email" required className={fieldClass} placeholder="partner@hotel.uz" value={appForm.email} onChange={(e) => setAppForm({ ...appForm, email: e.target.value })} />
                </Field>
                <Field label={tr("Telefon", "Телефон", "Phone")} htmlFor="pa-phone">
                  <input id="pa-phone" required className={fieldClass} value={appForm.phone} onChange={(e) => setAppForm({ ...appForm, phone: e.target.value })} />
                </Field>
                <Field label={tr("Kompaniya nomi", "Название компании", "Company name")} htmlFor="pa-comp">
                  <input id="pa-comp" required className={fieldClass} placeholder="Silk Road Hospitality MChJ" value={appForm.company_name} onChange={(e) => setAppForm({ ...appForm, company_name: e.target.value })} />
                </Field>
                <Field label={tr("STIR (9 raqam)", "ИНН (9 цифр)", "Tax ID (9 digits)")} htmlFor="pa-inn">
                  <input id="pa-inn" maxLength={9} required className={`${fieldClass} tnum`} placeholder="309123456" value={appForm.org_inn} onChange={(e) => setAppForm({ ...appForm, org_inn: e.target.value.replace(/\D/g, "").slice(0, 9) })} />
                </Field>
                <Field label={tr("Obyekt turi", "Тип объекта", "Entity type")} htmlFor="pa-kind">
                  <select id="pa-kind" className={fieldClass} value={appForm.entity_kind} onChange={(e) => setAppForm({ ...appForm, entity_kind: e.target.value as "venue" | "hotel" | "addon" })}>
                    <option value="venue">{tr("Konferens-zal / Kongress", "Конференц-зал / Конгресс", "Conference Hall / Congress")}</option>
                    <option value="hotel">{tr("Hamkor mehmonxona", "Отель-партнёр", "Partner hotel")}</option>
                    <option value="addon">{tr("AV / Keytering / Transfer", "AV / Кейтеринг / Трансфер", "AV / Catering / Transfer")}</option>
                  </select>
                </Field>
                <Field label={tr("Hudud", "Регион", "Region")} htmlFor="pa-reg">
                  <select id="pa-reg" className={fieldClass} value={appForm.region_key} onChange={(e) => setAppForm({ ...appForm, region_key: e.target.value })}>
                    {(regions.length > 0 ? regions : [{ key: "tashkent", name: "Toshkent" }]).map((r) => (
                      <option key={r.key} value={r.key}>{r.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label={tr("Shahar", "Город", "City")} htmlFor="pa-city">
                  <input id="pa-city" required className={fieldClass} value={appForm.city} onChange={(e) => setAppForm({ ...appForm, city: e.target.value })} />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={tr("Zal / Mehmonxona nomi", "Название зала / отеля", "Venue / Hotel name")} htmlFor="pa-ename">
                  <input id="pa-ename" required className={fieldClass} value={appForm.entity_name} onChange={(e) => setAppForm({ ...appForm, entity_name: e.target.value })} />
                </Field>
                <Field label={tr("Sig‘imi (kishi)", "Вместимость (чел.)", "Capacity (guests)")} htmlFor="pa-cap">
                  <input id="pa-cap" type="number" min={0} className={`${fieldClass} tnum`} value={appForm.capacity} onChange={(e) => setAppForm({ ...appForm, capacity: Number(e.target.value) || 0 })} />
                </Field>
                <Field label={tr("Kunlik narx (so‘m)", "Цена за день (сум)", "Daily rate (UZS)")} htmlFor="pa-price">
                  <input id="pa-price" type="number" min={0} className={`${fieldClass} tnum`} value={appForm.price_per_day} onChange={(e) => setAppForm({ ...appForm, price_per_day: Number(e.target.value) || 0 })} />
                </Field>
              </div>
              {appErr && <p role="alert" className="text-xs font-semibold text-bad">{appErr}</p>}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setApplyOpen(false)} className={buttonSecondary}>{tr("Bekor qilish", "Отмена", "Cancel")}</button>
                <button type="submit" disabled={appBusy} className={buttonPrimary}>
                  {appBusy ? tr("Yuborilmoqda…", "Отправка…", "Submitting…") : tr("Arizani yuborish", "Отправить заявку", "Submit application")}
                </button>
              </div>
            </form>
          )}
        </Modal>
      </div>
    );
  }

  const venueEntities = me?.entities.filter((e) => e.kind === "venue") ?? [];
  const pendingCount = dispatches.filter((d) => d.status === "pending").length;
  const totalNet = payouts.reduce((s, p) => s + p.net_amount, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={tr("HAMKOR PORTALI", "ПОРТАЛ ПАРТНЁРА", "PARTNER PORTAL")}
        title={me ? `${tr("Xush kelibsiz", "Добро пожаловать", "Welcome")}, ${me.first_name}` : tr("Hamkor Portali", "Портал партнёра", "Partner Portal")}
        subtitle={tr(
          "Faqat sizning obyektlaringizga kelgan bron so‘rovlari, qarshi takliflar, kalendar va sof to‘lovlar.",
          "Только заявки на бронь ваших объектов, встречные предложения, календарь и чистые выплаты.",
          "Booking requests, counter-offers, availability calendar, and net payouts strictly for your venues.",
        )}
        actions={
          <button type="button" onClick={() => void loadPartner()} className={buttonSecondary}>
            <IconRefresh /> {tr("Yangilash", "Обновить", "Refresh")}
          </button>
        }
      />

      {err && <ErrorBox error={err} onRetry={() => void loadPartner()} />}
      {actionMsg && (
        <div className="flex items-center gap-2 rounded-2xl border border-ok/30 bg-ok-bg px-4 py-3 text-sm font-semibold text-ok">
          <IconCheck /> {actionMsg}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatSparkCard
          icon={<IconBuilding />}
          label={tr("Biriktirilgan obyektlar", "Привязанные объекты", "Linked venues & properties")}
          value={String(me?.entities.length ?? 0)}
          hint={me?.entities.map((e) => e.name).join(", ") || "—"}
          tone="peach"
        />
        <StatSparkCard
          icon={<IconHandshake />}
          label={tr("Kutilayotgan so‘rovlar", "Ожидающие запросы", "Pending requests")}
          value={String(pendingCount)}
          hint={`${tr("Jami", "Всего", "Total")} ${dispatches.length} ${tr("ta buyurtma", "заявок", "requests")}`}
          tone="gold"
        />
        <StatSparkCard
          icon={<IconWallet />}
          label={tr("Sof hamkor tushumi", "Чистый доход партнёра", "Net partner revenue")}
          value={formatUZS(totalNet, lang)}
          hint={`${payouts.length} ${tr("ta payout yozuvi", "выплат", "payout records")}`}
          tone="ok"
        />
      </div>

      <Tabs
        items={[
          { id: "dispatches", label: tr("Kiruvchi so‘rovlar", "Входящие запросы", "Incoming dispatches"), count: dispatches.length },
          { id: "calendar", label: tr("Kalendar", "Календарь", "Calendar") },
          { id: "payouts", label: tr("Mening to‘lovlarim", "Мои выплаты", "My payouts"), count: payouts.length },
          { id: "rooming", label: "Rooming List" },
        ]}
        active={tab}
        onChange={setTab}
        label={tr("Hamkor bo‘limlari", "Разделы партнёра", "Partner sections")}
      />

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : tab === "dispatches" ? (
        dispatches.length === 0 ? (
          <EmptyState
            icon={<IconHandshake />}
            title={tr("Hozircha kiruvchi buyurtmalar yo‘q", "Входящих заявок пока нет", "No incoming dispatches yet")}
            description={tr(
              "Tashkilotchilar sizning maydon yoki mehmonxonangizni bron qilganda so‘rovlar shu yerda chiqadi.",
              "Когда организаторы забронируют вашу площадку или отель, запросы появятся здесь.",
              "Requests will appear here whenever organizers book your venue or hotel.",
            )}
          />
        ) : (
          <div className="space-y-3">
            {dispatches.map((d) => (
              <Card key={d.id} className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-ink">{tr("Bron", "Бронь", "Booking")} #{d.booking_id}</span>
                    <Badge tone="sand">{getVendorLabel(d.vendor_type, lang)}</Badge>
                    <DispatchStatus status={d.status} />
                    <BookingStatus status={d.booking_status} />
                    {d.is_backup && <Badge tone="info">{tr("Zaxira", "Резерв", "Backup")}</Badge>}
                  </div>
                  <p className="text-base font-bold text-ink">{d.vendor_name} · {d.venue_name}</p>
                  <p className="text-xs text-ink2">{d.payload_summary}</p>
                  <p className="tnum text-sm font-bold text-brand">{formatUZS(d.amount, lang)}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {d.vendor_type === "hotel" && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab("rooming");
                        void loadRooming(d.booking_id);
                      }}
                      className={`${buttonSecondary} min-h-9 px-3 text-xs`}
                    >
                      <IconUsers className="h-3.5 w-3.5" /> {tr("Mehmonlar", "Гости", "Guests")}
                    </button>
                  )}
                  {d.status === "pending" && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => void handleDecision(d.id, "approved")}
                        className={`${buttonPrimary} min-h-9 px-3 text-xs`}
                      >
                        <IconCheck className="h-3.5 w-3.5" /> {tr("Tasdiqlash", "Подтвердить", "Approve")}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => {
                          setCoTarget(d);
                          setCoAmount(d.amount);
                          setCoDate("");
                          setCoSpace("");
                          setCoNote("");
                          setCoErr(null);
                        }}
                        className={`${buttonSecondary} min-h-9 px-3 text-xs`}
                      >
                        {tr("Qarshi taklif", "Встречное предл.", "Counter-offer")}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => void handleDecision(d.id, "rejected")}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-bad/30 bg-bad-bg px-3 text-xs font-semibold text-bad hover:opacity-90"
                      >
                        <IconClose className="h-3.5 w-3.5" /> {tr("Rad etish", "Отклонить", "Decline")}
                      </button>
                    </>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )
      ) : tab === "calendar" ? (
        venueEntities.length === 0 ? (
          <EmptyState
            icon={<IconCalendar />}
            title={tr("Sizga maydon (zal) biriktirilmagan", "За вами не закреплена площадка", "No venue linked to your account")}
            description={tr("Oylik kalendarni boshqarish faqat zal hamkorlari uchun faol.", "Управление календарём доступно только для партнёров-площадок.", "Monthly calendar management is available for venue partners only.")}
          />
        ) : (
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <label htmlFor="pt-venue" className="text-xs font-bold uppercase text-ink2">{tr("Maydon", "Площадка", "Venue")}:</label>
                <select
                  id="pt-venue"
                  className={`${fieldClass} sm:w-64 shrink-0`}
                  value={selectedVenueId}
                  onChange={(e) => setSelectedVenueId(e.target.value)}
                >
                  {venueEntities.map((v) => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </select>
              </div>
              <p className="text-xs text-ink2">{tr("Bo‘sh kunni bosib «Bloklangan» ga o‘tkazing yoki qayta oching.", "Нажмите на свободный день, чтобы заблокировать или открыть его.", "Click a free day to block or reopen availability.")}</p>
            </div>

            {calBusy || !calendar ? (
              <Skeleton className="h-44" />
            ) : (
              <div className="grid grid-cols-5 gap-2 sm:grid-cols-7 md:grid-cols-10">
                {calendar.days.map((day) => {
                  const locked = day.status === "booked" || day.status === "pending";
                  const style =
                    day.status === "booked"
                      ? "border-bad/30 bg-bad-bg text-bad cursor-not-allowed"
                      : day.status === "pending"
                        ? "border-gold/30 bg-gold-bg text-gold cursor-not-allowed"
                        : day.status === "blocked"
                          ? "border-ink/30 bg-sand text-ink"
                          : "border-ok/30 bg-ok-bg/60 text-ok hover:bg-ok-bg";
                  return (
                    <button
                      key={day.date}
                      type="button"
                      disabled={locked}
                      onClick={() => void toggleCalendarDay(day.date, day.status)}
                      className={`rounded-xl border p-2 text-center text-xs font-semibold transition ${style}`}
                    >
                      <p className="tnum font-bold">{day.date.slice(-2)}</p>
                      <p className="mt-0.5 text-[10px] uppercase">
                        {day.status === "free"
                          ? tr("Bo‘sh", "Своб.", "Free")
                          : day.status === "blocked"
                            ? tr("Blok", "Блок", "Blocked")
                            : day.status === "pending"
                              ? tr("Hold", "Холд", "Hold")
                              : tr("Band", "Занято", "Booked")}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>
        )
      ) : tab === "payouts" ? (
        payouts.length === 0 ? (
          <EmptyState
            icon={<IconWallet />}
            title={tr("To‘lov yozuvlari hali yo‘q", "Записей о выплатах пока нет", "No payout records yet")}
            description={tr(
              "Tasdiqlangan bronlar bo‘yicha hisob-kitob shakllanganda sof summaning barchasi shu yerda ko‘rinadi.",
              "После расчётов по подтверждённым броням все суммы к выплате появятся здесь.",
              "Once settlements are generated for confirmed bookings, net amounts appear here.",
            )}
          />
        ) : (
          <Card className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-line bg-page text-[11px] font-bold uppercase tracking-wider text-ink2">
                  <tr>
                    <th className="px-5 py-3.5">{tr("Bron", "Бронь", "Booking")}</th>
                    <th className="px-4 py-3.5">{tr("Obyekt", "Объект", "Property")}</th>
                    <th className="px-4 py-3.5">{tr("Yalpi summa", "Брутто", "Gross")}</th>
                    <th className="px-4 py-3.5">{tr("Sof tushum", "К выплате", "Net payout")}</th>
                    <th className="px-5 py-3.5">{tr("Holat", "Статус", "Status")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {payouts.map((po) => (
                    <tr key={po.id}>
                      <td className="px-5 py-4 font-mono text-xs font-bold">{po.booking_id}</td>
                      <td className="px-4 py-4 font-semibold">{po.vendor_name}</td>
                      <td className="tnum px-4 py-4 text-ink2">{formatUZS(po.gross_amount, lang)}</td>
                      <td className="tnum px-4 py-4 font-bold text-ok">{formatUZS(po.net_amount, lang)}</td>
                      <td className="px-5 py-4">
                        <Badge tone={po.status === "paid" ? "ok" : "gold"}>
                          {po.status === "paid" ? tr("To‘langan", "Выплачено", "Paid") : tr("Kutilmoqda", "Ожидается", "Pending")}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <Field label={tr("Bron ID bo‘yicha mehmonlar ro‘yxati", "Список гостей по ID брони", "Guest list by Booking ID")} htmlFor="pt-rm-id">
                <input
                  id="pt-rm-id"
                  className={fieldClass}
                  placeholder={tr("Masalan: KRV-2026-0001", "Например: KRV-2026-0001", "e.g. KRV-2026-0001")}
                  value={roomBookingId}
                  onChange={(e) => setRoomBookingId(e.target.value)}
                />
              </Field>
            </div>
            <button type="button" onClick={() => void loadRooming(roomBookingId)} disabled={roomBusy} className={buttonPrimary}>
              {roomBusy ? tr("Yuklanmoqda…", "Загрузка…", "Loading…") : tr("Ro‘yxatni yuklash", "Загрузить список", "Load rooming list")}
            </button>
          </div>
          {roomErr && <p role="alert" className="text-xs font-semibold text-bad">{roomErr}</p>}
          {rooming && (
            <div className="overflow-x-auto">
              <p className="mb-2 text-xs font-semibold text-ink2">{tr("Jami mehmonlar", "Всего гостей", "Total guests")}: {rooming.total_guests}</p>
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="border-b border-line bg-page uppercase text-ink2">
                  <tr>
                    <th className="px-3 py-2.5">{tr("F.I.Sh", "ФИО", "Full name")}</th>
                    <th className="px-3 py-2.5">{tr("Pasport", "Паспорт", "Passport")}</th>
                    <th className="px-3 py-2.5">{tr("Xona turi", "Тип номера", "Room type")}</th>
                    <th className="px-3 py-2.5">{tr("Taom", "Питание", "Dietary")}</th>
                    <th className="px-3 py-2.5">{tr("Sana", "Даты", "Dates")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rooming.items.map((g) => (
                    <tr key={g.id}>
                      <td className="px-3 py-2.5 font-semibold text-ink">{g.full_name}</td>
                      <td className="px-3 py-2.5 font-mono text-ink2">{g.passport_masked}</td>
                      <td className="px-3 py-2.5 uppercase">{g.room_type}</td>
                      <td className="px-3 py-2.5">{g.dietary}</td>
                      <td className="tnum px-3 py-2.5 text-ink2">{g.check_in} → {g.check_out}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Qarshi taklif modali */}
      <Modal
        open={Boolean(coTarget)}
        onClose={() => setCoTarget(null)}
        title={tr("Qarshi taklif (Counter-Offer) yuborish", "Отправить встречное предложение", "Send Counter-Offer")}
        subtitle={coTarget ? `${tr("Bron", "Бронь", "Booking")} #${coTarget.booking_id} · ${tr("Joriy summa", "Текущая сумма", "Current amount")} ${formatUZS(coTarget.amount, lang)}` : undefined}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCounterOffer} className="space-y-4">
          <Field label={tr("Taklif etilayotgan summa (so‘m)", "Предлагаемая сумма (сум)", "Proposed amount (UZS)")} htmlFor="co-amt">
            <input
              id="co-amt"
              type="number"
              min={1}
              className={`${fieldClass} tnum`}
              value={coAmount}
              onChange={(e) => setCoAmount(Number(e.target.value) || 0)}
            />
          </Field>
          <Field label={tr("Muqobil sana (ixtiyoriy)", "Альтернативная дата (необяз.)", "Alternative date (optional)")} htmlFor="co-date">
            <input id="co-date" className={fieldClass} placeholder="2026-12-18" value={coDate} onChange={(e) => setCoDate(e.target.value)} />
          </Field>
          <Field label={tr("Muqobil zal nomi (ixtiyoriy)", "Альтернативный зал (необяз.)", "Alternative hall (optional)")} htmlFor="co-space">
            <input id="co-space" className={fieldClass} placeholder={tr("Kichik konferens zal", "Малый конференц-зал", "Small conference hall")} value={coSpace} onChange={(e) => setCoSpace(e.target.value)} />
          </Field>
          <Field label={tr("Izoh", "Комментарий", "Note")} htmlFor="co-note">
            <input id="co-note" className={fieldClass} placeholder={tr("Chegirma yoki qo‘shimcha shart…", "Скидка или дополнительное условие…", "Discount or extra terms…")} value={coNote} onChange={(e) => setCoNote(e.target.value)} />
          </Field>
          {coErr && <p role="alert" className="text-xs font-semibold text-bad">{coErr}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCoTarget(null)} className={buttonSecondary}>{tr("Bekor qilish", "Отмена", "Cancel")}</button>
            <button type="submit" disabled={coBusy} className={buttonPrimary}>
              {coBusy ? tr("Yuborilmoqda…", "Отправка…", "Sending…") : tr("Taklifni yuborish", "Отправить предложение", "Submit offer")}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
