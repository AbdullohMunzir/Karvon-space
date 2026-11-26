import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { createBooking, getVenue, lookupInn, previewBooking } from "../api/endpoints";
import type { InnLookupResult } from "../api/types";
import { IconBack, IconSpark, IconWarn } from "../components/Icons";
import { getVendorLabel } from "../components/StatusBadge";
import { EventStepBar } from "../components/EventStepBar";
import { Badge, Card, ErrorBox, Field, Skeleton, buttonPrimary, buttonSecondary, fieldClass } from "../components/Ui";
import { useAsync } from "../hooks/useAsync";
import { draftToInput } from "../lib/draftInput";
import { bookingDatesLocalized, formatUZS } from "../lib/format";
import { useDraft } from "../state/draft";
import { useI18n } from "../state/i18n";

const INN_RE = /^\d{9}$/;

/** Yagona smeta va bron. Narx FAQAT backenddan (preview), ilova hech narsa hisoblamaydi. */
export default function BookingPage() {
  const { draft, patch, reset } = useDraft();
  const { lang, tr } = useI18n();
  const navigate = useNavigate();
  const input = draftToInput(draft);
  const inputKey = JSON.stringify(input);
  const preview = useAsync((s) => previewBooking(input!, s), [inputKey], input !== null);
  const healedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const err = preview.error;
    if (!err || !draft.venueId) return;
    if (err.status === 404) {
      if (draft.spaceId !== null && err.code === "SPACE_NOT_FOUND") {
        patch({ spaceId: null });
      } else if (err.code === "VENUE_NOT_FOUND") {
        reset();
      }
      return;
    }
    const isStaleSelection =
      err.status === 422 &&
      err.code === "VALIDATION_ERROR" &&
      (err.message.includes("xizmat") || err.message.includes("ichki zal")) &&
      (draft.addonIds.length > 0 || draft.spaceId !== null);
    if (!isStaleSelection || healedKeyRef.current === inputKey) return;
    healedKeyRef.current = inputKey;
    let cancelled = false;
    void getVenue(draft.venueId)
      .then((v) => {
        if (cancelled) return;
        const validIds = new Set(v.addons.map((a) => a.id));
        const cleanAddons = draft.addonIds.filter((id) => validIds.has(id));
        const clearSpace = draft.spaceId !== null && err.message.includes("ichki zal");
        if (cleanAddons.length !== draft.addonIds.length || clearSpace) {
          patch({ addonIds: cleanAddons, ...(clearSpace ? { spaceId: null } : {}) });
        }
      })
      .catch(() => {
        /* agar maydon ham o'chgan bo'lsa foydalanuvchi reset qila oladi */
      });
    return () => {
      cancelled = true;
    };
  }, [preview.error, inputKey, draft.venueId, draft.addonIds, draft.spaceId, patch, reset]);

  const [eventTitle, setEventTitle] = useState("");
  const [orgName, setOrgName] = useState("");
  const [inn, setInn] = useState("");
  const [innMeta, setInnMeta] = useState<InnLookupResult | null>(null);
  const [innBusy, setInnBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  if (!input) {
    return (
      <Card className="mx-auto my-8 max-w-xl py-10 text-center">
        <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-peach text-brand">
          <IconSpark className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-bold text-ink">
          {tr("Avval maydon va sanani tanlang", "Сначала выберите площадку и даты", "Select a venue and dates first")}
        </h1>
        <p className="mt-2 text-sm text-ink2">
          {tr("Smeta tanlovlaringiz asosida tuziladi.", "Смета формируется на основе вашего выбора.", "The quote is built from your selections.")}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2.5">
          <Link to="/venues" className={buttonPrimary}>{tr("Maydonlarga o‘tish", "К площадкам", "Browse venues")}</Link>
        </div>
      </Card>
    );
  }

  const p = preview.data;
  const innOk = INN_RE.test(inn);
  const nameOk = orgName.trim().length >= 3;
  const canSend = Boolean(p?.can_submit) && innOk && nameOk && !busy && !preview.loading;

  const handleInnLookup = async () => {
    if (!innOk) return;
    setInnBusy(true);
    setSubmitError(null);
    try {
      const res = await lookupInn(inn);
      setInnMeta(res);
      setOrgName(res.org_name);
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : tr("STIR ma’lumotini topib bo‘lmadi.", "Не удалось найти данные по ИНН.", "Could not look up Tax ID (INN)."));
    } finally {
      setInnBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    setBusy(true);
    setSubmitError(null);
    try {
      const b = await createBooking({
        ...input,
        org_name: orgName.trim(),
        org_inn: inn,
        ...(eventTitle.trim() ? { event_title: eventTitle.trim() } : {}),
      });
      reset();
      navigate(`/bookings/${b.id}`, { replace: true, state: { created: true } });
    } catch (err) {
      const e2 = err instanceof ApiError ? err : null;
      setSubmitError(e2?.message ?? tr("Xatolik yuz berdi. Qayta urinib ko‘ring.", "Произошла ошибка. Попробуйте снова.", "An error occurred. Please try again."));
      if (e2 && ["DATES_NOT_AVAILABLE", "ROOMS_NOT_AVAILABLE"].includes(e2.code)) preview.reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <EventStepBar step={3} venueId={draft.venueId} />
      <Link to={`/venues/${draft.venueId}`} className="mb-4 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-ink2 hover:text-ink">
        <IconBack /> {tr("2-qadam: Xizmatlarni tahrirlash", "Шаг 2: Изменить услуги", "Step 2: Edit services")}
      </Link>
      <h1 className="mb-5 text-2xl font-bold">{tr("3-qadam: Yagona smeta va bron", "Шаг 3: Единая смета и бронь", "Step 3: Unified quote & booking")}</h1>

      {preview.error && !p && (
        <div className="space-y-3">
          <ErrorBox error={preview.error} onRetry={preview.reload} />
          <div>
            <button
              type="button"
              onClick={() => {
                reset();
                navigate("/venues");
              }}
              className={buttonSecondary}
            >
              {tr("Tanlovni tozalab boshqa maydon tanlash", "Очистить и выбрать другую площадку", "Reset selection & browse venues")}
            </button>
          </div>
        </div>
      )}
      {!p && !preview.error && (
        <div className="grid gap-5 lg:grid-cols-[1fr_400px]">
          <Skeleton className="h-96" />
          <Skeleton className="h-64" />
        </div>
      )}

      {p && (
        <div className="grid gap-5 lg:grid-cols-[1fr_400px]" aria-busy={preview.loading}>
          <div className="space-y-5">
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-brand">
                    {tr("Tanlangan maydon", "Выбранная площадка", "Selected venue")}
                  </p>
                  <h2 className="mt-1 text-lg font-bold">{p.venue_name}</h2>
                  <p className="mt-1 text-sm text-ink2">
                    <span className="tnum font-semibold text-ink">
                      {bookingDatesLocalized(p.date_start, p.duration_days, lang)}
                    </span>{" "}
                    ({p.duration_days} {tr("kun", p.duration_days === 1 ? "день" : "дня", p.duration_days === 1 ? "day" : "days")})
                    {p.time_slot && <> · <span className="tnum font-semibold text-ink">{p.time_slot}</span></>}
                    {p.with_host && <> · <Badge tone="gold">{tr("Host bilan", "С хостом", "With host")}</Badge></>}
                    {p.setup_days > 0 && (
                      <> · {tr(`montaj ${p.setup_days} kun oldin`, `монтаж за ${p.setup_days} дн.`, `setup ${p.setup_days}d prior`)}</>
                    )}
                  </p>
                </div>
                {draft.spaceId && <Badge tone="brand">{tr("Tanlangan ichki zal", "Выбранный зал", "Selected sub-hall")}</Badge>}
              </div>
            </Card>

            <Card>
              <h2 className="text-base font-bold">{tr("Hamkorlarga taqsimot", "Распределение по партнёрам", "Partner allocation")}</h2>
              <p className="mt-1 text-sm text-ink2">
                {tr(
                  "Har bir hamkor Telegram orqali faqat o‘z qismini va summasini oladi.",
                  "Каждый партнёр получает в Telegram только свою часть и сумму.",
                  "Each partner receives only their scope and payout via Telegram.",
                )}
              </p>
              <ul className="mt-3 divide-y divide-line" aria-label={tr("Hamkorlar", "Партнёры", "Partners")}>
                {p.lines.map((l, i) => (
                  <li key={i} className="flex items-start justify-between gap-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase text-ink2">{getVendorLabel(l.vendor_type, lang)}</p>
                      <p className="text-sm font-semibold">{l.vendor_name}</p>
                      <p className="text-xs text-ink2">{l.summary}</p>
                    </div>
                    <p className="tnum shrink-0 text-sm font-bold">{formatUZS(l.amount, lang)}</p>
                  </li>
                ))}
              </ul>
              {p.skipped_addon_ids.length > 0 && (
                <p className="mt-3 text-xs text-gold">
                  {tr(
                    `Xona bloki yoki ekspo konfiguratori tanlangani uchun ${p.skipped_addon_ids.length} ta xizmat alohida hisoblanmadi.`,
                    `${p.skipped_addon_ids.length} усл. не считаются отдельно при выборе блока номеров или экспо-конфигуратора.`,
                    `${p.skipped_addon_ids.length} service(s) were not billed separately because room block or expo configurator is active.`,
                  )}
                </p>
              )}
            </Card>
          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <Card>
              <h2 className="text-base font-bold">{tr("Korporativ smeta", "Корпоративная смета", "Corporate quote")}</h2>
              <dl className="mt-3 space-y-2 text-sm">
                <Row k={tr("Zal ijarasi", "Аренда зала", "Hall rental")} v={p.breakdown.hall_cost} lang={lang} />
                {p.breakdown.room_block_cost > 0 && <Row k={tr("Xonalar bloki", "Блок номеров", "Room block")} v={p.breakdown.room_block_cost} lang={lang} />}
                {p.breakdown.expo_cost > 0 && <Row k={tr("Ekspo xizmatlari", "Экспо-услуги", "Expo services")} v={p.breakdown.expo_cost} lang={lang} />}
                {p.breakdown.addons_cost > 0 && <Row k={tr("Mahalliy xizmatlar", "Локальные услуги", "Local services")} v={p.breakdown.addons_cost} lang={lang} />}
                {(p.volunteers_cost ?? 0) > 0 && <Row k={tr("Volontyorlar jamoasi", "Команда волонтёров", "Event volunteers")} v={p.volunteers_cost ?? 0} lang={lang} />}
                {(p.polygraphy_cost ?? 0) > 0 && <Row k={tr("Poligrafiya va payoklar", "Полиграфия и наборы", "Polygraphy & packs")} v={p.polygraphy_cost ?? 0} lang={lang} />}
                <div className="border-t border-line pt-2">
                  <Row k={tr("Xizmatlar qiymati (QQSsiz)", "Стоимость услуг (без НДС)", "Subtotal (excl. VAT)")} v={p.subtotal} lang={lang} />
                </div>
                <Row k={tr("QQS (12%)", "НДС (12%)", "VAT (12%)")} v={p.vat_amount} lang={lang} />
                <div className="flex items-baseline justify-between border-t border-line pt-3 text-base font-bold">
                  <dt>{tr("Jami (QQS bilan)", "Итого (с НДС)", "Total (incl. VAT)")}</dt>
                  <dd className="tnum text-lg text-brand" data-testid="total">{formatUZS(p.total_price, lang)}</dd>
                </div>
              </dl>
              <p className="mt-2 text-xs text-ink2">{p.tax_note}</p>

              {p.blockers.length > 0 && (
                <ul role="alert" className="mt-4 space-y-2 rounded-xl bg-bad-bg p-3 text-sm font-semibold text-bad">
                  {p.blockers.map((b) => (
                    <li key={b} className="flex items-start gap-2">
                      <IconWarn className="mt-0.5 shrink-0" />
                      {b}
                    </li>
                  ))}
                </ul>
              )}

              <form onSubmit={submit} className="mt-5 space-y-3" noValidate>
                <h3 className="text-sm font-bold">{tr("Buyurtmachi kompaniya", "Компания-заказчик", "Client company")}</h3>
                <Field label={tr("Tadbir nomi (ixtiyoriy)", "Название мероприятия (необяз.)", "Event title (optional)")} htmlFor="b-title">
                  <input
                    id="b-title"
                    className={fieldClass}
                    placeholder={tr("Masalan: Yillik Moliya Forumi 2026", "Например: Ежегодный Финансовый Форум 2026", "e.g. Annual Finance Forum 2026")}
                    maxLength={200}
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                  />
                </Field>
                <Field label={tr("Kompaniya / agentlik nomi", "Название компании / агентства", "Company / agency name")} htmlFor="b-name" hint={innMeta ? `MFO ${innMeta.mfo}` : undefined}>
                  <input
                    id="b-name"
                    className={fieldClass}
                    autoComplete="organization"
                    maxLength={200}
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                  />
                </Field>
                <Field label={tr("STIR (9 raqam)", "ИНН (9 цифр)", "Tax ID / INN (9 digits)")} htmlFor="b-inn">
                  <div className="flex gap-2">
                    <input
                      id="b-inn"
                      className={`${fieldClass} tnum`}
                      inputMode="numeric"
                      autoComplete="off"
                      value={inn}
                      aria-invalid={inn.length > 0 && !innOk}
                      onChange={(e) => setInn(e.target.value.replace(/\D/g, "").slice(0, 9))}
                    />
                    <button
                      type="button"
                      onClick={handleInnLookup}
                      disabled={!innOk || innBusy}
                      className={`${buttonSecondary} shrink-0 px-3 text-xs`}
                    >
                      <IconSpark className="h-3.5 w-3.5 text-brand" /> {innBusy ? "…" : tr("STIR topish", "Найти ИНН", "Lookup INN")}
                    </button>
                  </div>
                </Field>
                {inn.length > 0 && !innOk && (
                  <p className="text-xs text-bad">
                    {tr("STIR aniq 9 ta raqamdan iborat bo‘lishi kerak.", "ИНН должен состоять ровно из 9 цифр.", "Tax ID must be exactly 9 digits.")}
                  </p>
                )}
                {innMeta && (
                  <p className="rounded-xl bg-ok-bg px-3 py-2 text-xs font-semibold text-ok">
                    {tr("Reestr tasdiqladi", "Реестр подтвердил", "Registry verified")}: {innMeta.org_name} · {innMeta.address}
                  </p>
                )}

                {submitError && (
                  <p role="alert" className="rounded-xl bg-bad-bg p-3 text-sm font-semibold text-bad">
                    {submitError}
                  </p>
                )}
                <button type="submit" disabled={!canSend} className={`${buttonPrimary} w-full`}>
                  {busy ? tr("Yuborilmoqda…", "Отправка…", "Submitting…") : tr("Bron yuborish", "Отправить бронь", "Submit booking")}
                </button>
                <Link to={`/venues/${draft.venueId}`} className={`${buttonSecondary} w-full`}>
                  {tr("Tanlovlarni o‘zgartirish", "Изменить выбор", "Modify selection")}
                </Link>
              </form>
              <p className="mt-3 text-xs text-ink2">
                {tr(
                  "Yuborilgach hamkorlarga Telegram orqali so‘rov ketadi. Bandlik hamkor tasdig‘i bilan mustahkamlanadi.",
                  "После отправки партнёрам уйдёт запрос в Telegram. Бронь фиксируется после подтверждения.",
                  "Once submitted, requests are dispatched via Telegram. Dates lock upon partner confirmation.",
                )}
              </p>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}

function Row({ k, v, lang }: { k: string; v: number; lang: "uz" | "ru" | "en" }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-ink2">{k}</dt>
      <dd className="tnum font-semibold">{formatUZS(v, lang)}</dd>
    </div>
  );
}
