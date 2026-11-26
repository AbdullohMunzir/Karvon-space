import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError } from "../api/client";
import {
  convertProposalToBooking,
  createProposal,
  getVenueSpaces,
  getVenues,
  listProposals,
  lookupInn,
  shareProposal,
} from "../api/endpoints";
import type { CancellationTerms, InnLookupResult, Proposal, ProposalOptionIn, VenueSpace } from "../api/types";
import {
  IconArrow,
  IconBuilding,
  IconCheck,
  IconClock,
  IconCopy,
  IconExternal,
  IconPlus,
  IconProposal,
  IconShield,
  IconSpark,
  IconWarn,
} from "../components/Icons";
import { ProposalStatus } from "../components/StatusBadge";
import {
  Badge,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Modal,
  PageHeader,
  Skeleton,
  buttonEspresso,
  buttonPrimary,
  buttonSecondary,
  fieldClass,
} from "../components/Ui";
import { useAsync } from "../hooks/useAsync";
import { useLiveUpdates } from "../hooks/useLiveUpdates";
import { formatInt, formatUZS } from "../lib/format";
import { formatCategoryLabel, useI18n } from "../state/i18n";

const LABELS = ["Variant A", "Variant B", "Variant C", "Variant D"];
const FORMATS = ["Konferensiya & Forum", "Ko‘rgazma & Ekspo", "Korporativ Off-site & Roadshow"];

interface OptionDraft {
  label: string;
  venue_id: string;
  space_id: string;
  start_day: number;
  duration_days: number;
  required_rooms: number;
  std_booths_3x3: number;
  vip_booths_6x3: number;
  setup_days: number;
  cancellation_terms: CancellationTerms;
}

const emptyOption = (idx: number, defaultVenueId: string): OptionDraft => ({
  label: LABELS[idx] ?? `Variant ${idx + 1}`,
  venue_id: defaultVenueId,
  space_id: "",
  start_day: 16,
  duration_days: 2,
  required_rooms: 120,
  std_booths_3x3: 0,
  vip_booths_6x3: 0,
  setup_days: 0,
  cancellation_terms: "flexible_30d",
});

export default function ProposalsPage() {
  const navigate = useNavigate();
  const { lang, tr } = useI18n();
  const [params, setParams] = useSearchParams();
  const proposalsQ = useAsync((s) => listProposals(s), []);
  const venuesQ = useAsync((s) => getVenues({}, s), []);
  useLiveUpdates(proposalsQ.reload);

  const items = proposalsQ.data ?? [];
  const selectedId = params.get("id") ?? items[0]?.id ?? null;
  const active = items.find((p) => p.id === selectedId) ?? items[0] ?? null;

  const [builderOpen, setBuilderOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const selectProposal = (id: string) => {
    setActionError(null);
    setParams({ id }, { replace: true });
  };

  const handleShare = async (p: Proposal) => {
    setActionBusy(`share-${p.id}`);
    setActionError(null);
    try {
      const updated = await shareProposal(p.id);
      proposalsQ.reload();
      if (updated.share_token) {
        const url = `${window.location.origin}/p/${updated.share_token}`;
        try {
          await navigator.clipboard.writeText(url);
        } catch {
          /* jsdom yoki ruxsat yo'q */
        }
        setCopiedId(p.id);
        setTimeout(() => setCopiedId(null), 3000);
      }
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : tr("Havola yaratishda xatolik.", "Ошибка при создании ссылки.", "Failed to create share link."));
    } finally {
      setActionBusy(null);
    }
  };

  const handleConvert = async (p: Proposal, optionId: number, holdType: "standard" | "soft_hold") => {
    setActionBusy(`conv-${optionId}-${holdType}`);
    setActionError(null);
    try {
      const booking = await convertProposalToBooking(p.id, { option_id: optionId, hold_type: holdType });
      navigate(`/bookings/${booking.id}`, { state: { created: true } });
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : tr("Bronga aylantirishda xatolik.", "Ошибка при конвертации в бронь.", "Failed to convert to booking."));
    } finally {
      setActionBusy(null);
    }
  };

  const shareUrl = active?.share_token ? `${window.location.origin}/p/${active.share_token}` : null;

  return (
    <div>
      <PageHeader
        eyebrow={tr("TIJORIY TAKLIFLAR · 2–4 ZAL TAQQOSLASH", "КОММЕРЧЕСКИЕ ПРЕДЛОЖЕНИЯ · 2–4 ЗАЛА", "COMMERCIAL PROPOSALS · 2–4 VENUES")}
        title={tr("CFO Takliflar Studiyasi", "Студия предложений для CFO", "CFO Proposal Studio")}
        subtitle={tr(
          "Bir nechta maydonni yonma-yon taqqoslang, Moliya direktoriga parolsiz 1-klik havola yuboring va tasdiqlangan variantni darhol bronga aylantiring.",
          "Сравнивайте площадки рядом, отправляйте CFO ссылку без пароля в 1 клик и сразу переводите выбранный вариант в бронь.",
          "Compare venues side by side, send a passwordless 1-click link to your CFO, and convert approved options straight into bookings.",
        )}
        actions={
          <button type="button" onClick={() => setBuilderOpen(true)} className={buttonPrimary}>
            <IconPlus /> {tr("Yangi CFO taklifi", "Новое предложение CFO", "New CFO proposal")}
          </button>
        }
      />

      {proposalsQ.error && !proposalsQ.data && <ErrorBox error={proposalsQ.error} onRetry={proposalsQ.reload} />}
      {actionError && (
        <div role="alert" className="mb-4 flex items-center gap-2 rounded-2xl border border-bad/25 bg-bad-bg px-4 py-3 text-sm font-semibold text-bad">
          <IconWarn className="shrink-0" /> {actionError}
        </div>
      )}

      {!proposalsQ.data && !proposalsQ.error && (
        <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
          <Skeleton className="h-80" />
          <Skeleton className="h-96" />
        </div>
      )}

      {proposalsQ.data && items.length === 0 && (
        <EmptyState
          icon={<IconProposal />}
          title={tr("Hali CFO taklifi tuzilmagan", "Предложений для CFO пока нет", "No CFO proposals yet")}
          description={tr(
            "2 tadan 4 tagacha zalni bitta taqqoslash jadvaliga yig‘ing va rahbariyatga parolsiz tasdiqlash havolasini yuboring.",
            "Соберите от 2 до 4 залов в единую таблицу сравнения и отправьте руководству ссылку для согласования без пароля.",
            "Combine 2 to 4 venues into one comparison matrix and send a passwordless approval link to leadership.",
          )}
          action={
            <button type="button" onClick={() => setBuilderOpen(true)} className={buttonPrimary}>
              <IconPlus /> {tr("Birinchi taklifni tuzish", "Создать первое предложение", "Create first proposal")}
            </button>
          }
        />
      )}

      {items.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-[310px_1fr]">
          {/* Left Proposals List */}
          <Card className="h-fit p-3">
            <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-ink2">
              {tr("Barcha takliflar", "Все предложения", "All proposals")} ({items.length})
            </p>
            <ul className="space-y-1.5" aria-label={tr("Takliflar ro‘yxati", "Список предложений", "Proposal list")}>
              {items.map((p) => {
                const isSel = active?.id === p.id;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => selectProposal(p.id)}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        isSel
                          ? "border-brand/45 bg-peach/70 shadow-xs"
                          : "border-transparent bg-page/60 hover:border-line hover:bg-card"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="line-clamp-1 text-sm font-bold text-ink">{p.title}</p>
                        <ProposalStatus status={p.status} />
                      </div>
                      <p className="mt-1 truncate text-xs text-ink2">
                        {p.org_name} · {formatInt(p.delegates)} {tr("delegat", "делегатов", "delegates")}
                      </p>
                      <p className="mono mt-1.5 text-[11px] text-ink2">
                        {p.id} · {p.options.length} {tr("variant", "вар.", "options")}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>

          {/* Right Comparison Workspace */}
          {active && (
            <div className="space-y-5">
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mono text-xs font-semibold text-brand">{active.id}</span>
                      <ProposalStatus status={active.status} />
                    </div>
                    <h2 className="mt-1.5 text-xl font-bold text-ink">{active.title}</h2>
                    <p className="mt-1 text-sm text-ink2">
                      {active.org_name} ({tr("STIR", "ИНН", "INN")}: <span className="mono">{active.org_inn}</span>) · {formatCategoryLabel(active.event_format, lang)} ·{" "}
                      <span className="tnum font-semibold text-ink">{formatInt(active.delegates)} {tr("delegat", "делегатов", "delegates")}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={actionBusy === `share-${active.id}`}
                      onClick={() => handleShare(active)}
                      className={buttonEspresso}
                    >
                      <IconCopy />
                      {copiedId === active.id
                        ? tr("Havola nusxalandi!", "Ссылка скопирована!", "Link copied!")
                        : active.share_token
                          ? tr("CFO havolasini nusxalash", "Скопировать ссылку CFO", "Copy CFO link")
                          : tr("CFO havolasi yaratish", "Создать ссылку для CFO", "Create CFO link")}
                    </button>
                    {active.share_token && (
                      <Link to={`/p/${active.share_token}`} target="_blank" className={buttonSecondary}>
                        <IconExternal /> {tr("CFO oynasini ochish", "Открыть окно CFO", "Open CFO view")}
                      </Link>
                    )}
                  </div>
                </div>

                {shareUrl && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-page px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink2">
                        {tr("Loginsiz CFO tasdiqlash havolasi", "Ссылка согласования для CFO (без входа)", "Passwordless CFO approval link")}
                      </p>
                      <p className="mono truncate text-xs font-semibold text-brand">{shareUrl}</p>
                    </div>
                    <Badge tone="info">{tr("Komissiya yashirin", "Комиссия скрыта", "Fee hidden")}</Badge>
                  </div>
                )}

                {active.cfo_name && (
                  <div
                    className={`mt-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border px-4 py-3 ${
                      active.status === "approved" || active.status === "converted"
                        ? "border-ok/30 bg-ok-bg text-ok"
                        : "border-gold/30 bg-gold-bg text-gold"
                    }`}
                  >
                    <div>
                      <p className="text-sm font-bold">
                        {tr("CFO qarori", "Решение CFO", "CFO decision")} ({active.cfo_name}):{" "}
                        {active.status === "changes_requested"
                          ? tr("Tuzatish so‘raldi", "Запрошены правки", "Changes requested")
                          : tr("Tasdiqlandi", "Утверждено", "Approved")}
                      </p>
                      {active.cfo_decision_note && <p className="mt-0.5 text-xs opacity-90">{active.cfo_decision_note}</p>}
                    </div>
                    {active.converted_booking_id && (
                      <Link to={`/bookings/${active.converted_booking_id}`} className={buttonPrimary}>
                        {tr("Yaratilgan bronni ochish", "Открыть созданную бронь", "Open created booking")} <IconArrow />
                      </Link>
                    )}
                  </div>
                )}
              </Card>

              {/* Side-by-side Options Matrix */}
              <div className={`grid gap-4 ${active.options.length >= 3 ? "md:grid-cols-2 xl:grid-cols-3" : "md:grid-cols-2"}`}>
                {active.options.map((opt) => {
                  const isCfoPick = active.selected_option_id === opt.id;
                  const rb = opt.snapshot?.room_block;
                  const expo = opt.snapshot?.expo;
                  const bd = opt.snapshot?.breakdown;
                  const converted = Boolean(active.converted_booking_id);

                  return (
                    <Card
                      key={opt.id}
                      className={`flex flex-col justify-between ${
                        isCfoPick ? "border-2 border-ok ring-2 ring-ok/15" : ""
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <Badge tone={isCfoPick ? "ok" : "brand"}>{opt.label}</Badge>
                          {isCfoPick && (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-ok">
                              <IconCheck /> {tr("CFO tanlovi", "Выбор CFO", "CFO pick")}
                            </span>
                          )}
                        </div>
                        <h3 className="mt-3 text-lg font-bold text-ink">{opt.venue_name}</h3>
                        <p className="mt-0.5 text-xs text-ink2">
                          {opt.city} · <span className="mono">{opt.date_start}</span> · {opt.duration_days}{" "}
                          {tr("kun", opt.duration_days === 1 ? "день" : "дня", opt.duration_days === 1 ? "day" : "days")}
                          {opt.setup_days > 0 ? ` (+${opt.setup_days} ${tr("montaj", "монтаж", "setup")})` : ""}
                        </p>

                        <div className="mt-4 rounded-xl bg-page p-3.5">
                          <p className="text-[11px] font-semibold uppercase text-ink2">
                            {tr("Jami (12% QQS bilan)", "Итого (с НДС 12%)", "Total (incl. 12% VAT)")}
                          </p>
                          <p className="tnum mt-0.5 text-2xl font-bold text-ink">{formatUZS(opt.total_price, lang)}</p>
                          <p className="tnum mt-1 text-xs font-semibold text-brand">
                            {tr("1 delegat", "1 делегат", "1 delegate")}: {formatUZS(opt.per_delegate_cost, lang)}
                          </p>
                        </div>

                        <dl className="mt-4 space-y-1.5 text-xs">
                          {bd && (
                            <>
                              <Row label={tr("Zal ijarasi", "Аренда зала", "Hall rental")} value={formatUZS(bd.hall_cost, lang)} />
                              {bd.room_block_cost > 0 && <Row label={tr("Split Room Block", "Split Room Block", "Split Room Block")} value={formatUZS(bd.room_block_cost, lang)} />}
                              {bd.expo_cost > 0 && <Row label={tr("Ekspo stend & montaj", "Экспо-стенды и монтаж", "Expo booths & setup")} value={formatUZS(bd.expo_cost, lang)} />}
                              {bd.addons_cost > 0 && <Row label={tr("Qo‘shimcha xizmatlar", "Доп. услуги", "Add-on services")} value={formatUZS(bd.addons_cost, lang)} />}
                            </>
                          )}
                          <div className="border-t border-line pt-1.5">
                            <Row label={tr("Sof jami (QQSsiz)", "Итого без НДС", "Subtotal (excl. VAT)")} value={formatUZS(opt.subtotal, lang)} />
                            <Row label={tr("QQS (12%)", "НДС (12%)", "VAT (12%)")} value={formatUZS(opt.vat_amount, lang)} />
                          </div>
                        </dl>

                        {rb && rb.required_rooms > 0 && (
                          <div className="mt-3 rounded-xl border border-line bg-card p-2.5 text-xs">
                            <p className="font-semibold text-ink">
                              {tr("Xona bloki", "Блок номеров", "Room block")}: {rb.covered_rooms}/{rb.required_rooms}{" "}
                              {tr("xona", "ном.", "rooms")} {rb.is_split ? "(Split)" : ""}
                            </p>
                            <p className="mt-0.5 text-[11px] text-ink2">
                              {rb.allocations.map((a) => `${a.hotel_name} (${a.rooms})`).join(" + ")}
                            </p>
                          </div>
                        )}

                        {expo && (expo.std_booths_3x3 > 0 || expo.vip_booths_6x3 > 0) && (
                          <div className="mt-2 rounded-xl border border-line bg-card p-2.5 text-xs">
                            <p className="font-semibold text-ink">
                              {tr("Ekspo", "Экспо", "Expo")}: {expo.used_sqm}/{expo.sqm_limit} m² · {expo.used_kw}/{expo.kw_limit} kW
                            </p>
                          </div>
                        )}
                      </div>

                      {!converted && (
                        <div className="mt-5 space-y-2 border-t border-line pt-4">
                          <button
                            type="button"
                            disabled={actionBusy !== null}
                            onClick={() => handleConvert(active, opt.id, "standard")}
                            className={`${buttonPrimary} w-full`}
                          >
                            {actionBusy === `conv-${opt.id}-standard`
                              ? tr("Yaratilmoqda…", "Создание…", "Creating…")
                              : tr("Bronga aylantirish", "Перевести в бронь", "Convert to booking")}
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy !== null}
                            onClick={() => handleConvert(active, opt.id, "soft_hold")}
                            className={`${buttonSecondary} w-full`}
                          >
                            <IconClock />
                            {actionBusy === `conv-${opt.id}-soft_hold`
                              ? tr("Bloklanmoqda…", "Блокировка…", "Holding…")
                              : tr("48s Soft Hold bilan band qilish", "Забронировать на 48ч Soft Hold", "Reserve with 48h Soft Hold")}
                          </button>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <ProposalBuilderModal
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        venues={venuesQ.data?.items ?? []}
        onCreated={(created) => {
          setBuilderOpen(false);
          proposalsQ.reload();
          setParams({ id: created.id }, { replace: true });
        }}
      />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-ink2">{label}</dt>
      <dd className="tnum font-semibold text-ink">{value}</dd>
    </div>
  );
}

function ProposalBuilderModal({
  open,
  onClose,
  venues,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  venues: { id: string; name: string; city: string; formats: string[] }[];
  onCreated: (p: Proposal) => void;
}) {
  const { lang, tr } = useI18n();
  const [title, setTitle] = useState("");
  const [eventFormat, setEventFormat] = useState(FORMATS[0]);
  const [delegates, setDelegates] = useState(300);
  const [orgInn, setOrgInn] = useState("");
  const [orgName, setOrgName] = useState("");
  const [innMeta, setInnMeta] = useState<InnLookupResult | null>(null);
  const [innBusy, setInnBusy] = useState(false);
  const [options, setOptions] = useState<OptionDraft[]>([]);
  const [spacesByVenue, setSpacesByVenue] = useState<Record<string, VenueSpace[]>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (open && options.length === 0 && venues.length > 0) {
      setOptions([
        emptyOption(0, venues[0].id),
        emptyOption(1, venues[1]?.id ?? venues[0].id),
      ]);
    }
  }, [open, venues, options.length]);

  const loadSpacesFor = useCallback(
    async (venueId: string) => {
      if (!venueId || spacesByVenue[venueId]) return;
      try {
        const list = await getVenueSpaces(venueId);
        setSpacesByVenue((prev) => ({ ...prev, [venueId]: list }));
      } catch {
        /* sub-space bo'lmasa e'tiborsiz */
      }
    },
    [spacesByVenue],
  );

  useEffect(() => {
    if (!open) return;
    options.forEach((o) => {
      if (o.venue_id) void loadSpacesFor(o.venue_id);
    });
  }, [open, options, loadSpacesFor]);

  const doInnLookup = async () => {
    if (!/^\d{9}$/.test(orgInn)) {
      setErr(tr("STIR aniq 9 ta raqamdan iborat bo‘lishi kerak.", "ИНН должен состоять ровно из 9 цифр.", "Tax ID must be exactly 9 digits."));
      return;
    }
    setInnBusy(true);
    setErr(null);
    try {
      const res = await lookupInn(orgInn);
      setInnMeta(res);
      setOrgName(res.org_name);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : tr("STIR tekshiruvida xatolik.", "Ошибка проверки ИНН.", "Tax ID lookup failed."));
    } finally {
      setInnBusy(false);
    }
  };

  const patchOpt = (idx: number, patch: Partial<OptionDraft>) => {
    setOptions((prev) => prev.map((o, i) => (i === idx ? { ...o, ...patch } : o)));
  };

  const addOption = () => {
    if (options.length >= 4 || venues.length === 0) return;
    const nextVenue = venues[options.length % venues.length].id;
    setOptions((prev) => [...prev, emptyOption(prev.length, nextVenue)]);
  };

  const removeOption = (idx: number) => {
    if (options.length <= 1) return;
    setOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (title.trim().length < 3) return setErr(tr("Tadbir nomini kamida 3 harf kiriting.", "Введите название мероприятия (мин. 3 символа).", "Enter an event title (min 3 characters)."));
    if (!/^\d{9}$/.test(orgInn)) return setErr("STIR aniq 9 ta raqam bo‘lishi kerak.");
    if (orgName.trim().length < 2) return setErr(tr("Kompaniya nomini kiriting.", "Введите название компании.", "Enter the company name."));

    const payloadOptions: ProposalOptionIn[] = options.map((o) => ({
      label: o.label.trim() || "Variant",
      venue_id: o.venue_id,
      space_id: o.space_id || null,
      start_day: o.start_day,
      duration_days: o.duration_days,
      required_rooms: o.required_rooms,
      addon_ids: [],
      expo_config:
        o.std_booths_3x3 + o.vip_booths_6x3 > 0
          ? { std_booths_3x3: o.std_booths_3x3, vip_booths_6x3: o.vip_booths_6x3, setup_days: o.setup_days }
          : null,
      apply_pricing_rules: true,
      cancellation_terms: o.cancellation_terms,
    }));

    setBusy(true);
    try {
      const created = await createProposal({
        title: title.trim(),
        org_name: orgName.trim(),
        org_inn: orgInn,
        event_format: eventFormat,
        delegates,
        options: payloadOptions,
      });
      onCreated(created);
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : tr("Taklif yaratishda xatolik.", "Ошибка при создании предложения.", "Failed to create proposal."));
    } finally {
      setBusy(false);
    }
  };

  const formatOptLabel = (f: string) =>
    f === "Korporativ Off-site & Roadshow"
      ? tr("Korporativ Off-site & Roadshow", "Корпоративный выезд и Roadshow", "Corporate Off-site & Roadshow")
      : formatCategoryLabel(f, lang);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr("Yangi CFO Taqqoslash Taklifi (1–4 zal)", "Новое предложение CFO для сравнения (1–4 зала)", "New CFO Comparison Proposal (1–4 halls)")}
      subtitle={tr(
        "Barcha variantlar narxi, Split Room Block va 12% QQS server tomonda aniq hisoblanadi.",
        "Цена всех вариантов, Split Room Block и НДС 12% точно рассчитываются на сервере.",
        "All option prices, Split Room Blocks, and 12% VAT are computed accurately on the server.",
      )}
      maxWidth="max-w-3xl"
    >
      <form onSubmit={submit} className="space-y-5" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tr("Tadbir nomi", "Название мероприятия", "Event title")} htmlFor="p-title">
            <input id="p-title" className={fieldClass} placeholder={tr("Masalan: UzAuto Spring Forum 2027", "Например: UzAuto Spring Forum 2027", "e.g. UzAuto Spring Forum 2027")} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label={tr("Format", "Формат", "Format")} htmlFor="p-format">
            <select id="p-format" className={fieldClass} value={eventFormat} onChange={(e) => setEventFormat(e.target.value)}>
              {FORMATS.map((f) => <option key={f} value={f}>{formatOptLabel(f)}</option>)}
            </select>
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-[160px_1fr_140px]">
          <Field label={tr("STIR (9 raqam)", "ИНН (9 цифр)", "Tax ID / INN (9 digits)")} htmlFor="p-inn">
            <div className="flex gap-1.5">
              <input
                id="p-inn"
                className={`${fieldClass} mono`}
                inputMode="numeric"
                placeholder="309482715"
                value={orgInn}
                onChange={(e) => setOrgInn(e.target.value.replace(/\D/g, "").slice(0, 9))}
              />
            </div>
          </Field>
          <Field label={tr("Kompaniya nomi", "Название компании", "Company name")} htmlFor="p-org" hint={innMeta ? `MFO: ${innMeta.mfo}` : undefined}>
            <div className="flex gap-2">
              <input id="p-org" className={fieldClass} placeholder={tr("Kompaniya MChJ / AJ", "ООО / АО Компания", "Company LLC / JSC")} value={orgName} onChange={(e) => setOrgName(e.target.value)} />
              <button type="button" onClick={doInnLookup} disabled={innBusy || orgInn.length !== 9} className={`${buttonSecondary} shrink-0 px-3 text-xs`}>
                <IconSpark className="h-3.5 w-3.5 text-brand" /> {innBusy ? "…" : tr("STIR topish", "Найти ИНН", "Lookup INN")}
              </button>
            </div>
          </Field>
          <Field label={tr("Delegatlar", "Делегаты", "Delegates")} htmlFor="p-del">
            <input id="p-del" type="number" min={10} max={50000} className={`${fieldClass} tnum`} value={delegates} onChange={(e) => setDelegates(Math.max(1, Number(e.target.value) || 1))} />
          </Field>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-wider text-ink2">
              {tr("Taqqoslanadigan maydon variantlari", "Сравниваемые варианты площадок", "Comparable venue options")} ({options.length}/4)
            </p>
            {options.length < 4 && (
              <button type="button" onClick={addOption} className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline">
                <IconPlus className="h-3.5 w-3.5" /> {tr("Variant qo‘shish", "Добавить вариант", "Add option")}
              </button>
            )}
          </div>

          {options.map((o, idx) => {
            const spaces = spacesByVenue[o.venue_id] ?? [];
            return (
              <div key={idx} className="rounded-2xl border border-line bg-page p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <IconBuilding className="text-brand" />
                    <input
                      aria-label={tr(`Variant ${idx + 1} nomi`, `Название варианта ${idx + 1}`, `Option ${idx + 1} label`)}
                      value={o.label}
                      onChange={(e) => patchOpt(idx, { label: e.target.value })}
                      className="rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-bold text-ink"
                    />
                  </div>
                  {options.length > 1 && (
                    <button type="button" onClick={() => removeOption(idx)} className="text-xs font-semibold text-bad hover:underline">
                      {tr("O‘chirish", "Удалить", "Remove")}
                    </button>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label={tr("Maydon", "Площадка", "Venue")} htmlFor={`opt-v-${idx}`}>
                    <select
                      id={`opt-v-${idx}`}
                      className={fieldClass}
                      value={o.venue_id}
                      onChange={(e) => patchOpt(idx, { venue_id: e.target.value, space_id: "" })}
                    >
                      {venues.map((v) => (
                        <option key={v.id} value={v.id}>{v.name} ({v.city})</option>
                      ))}
                    </select>
                  </Field>

                  <Field label={tr("Ichki zal (ixtiyoriy)", "Внутренний зал (необяз.)", "Sub-hall (optional)")} htmlFor={`opt-sp-${idx}`}>
                    <select
                      id={`opt-sp-${idx}`}
                      className={fieldClass}
                      value={o.space_id}
                      onChange={(e) => patchOpt(idx, { space_id: e.target.value })}
                    >
                      <option value="">{tr("Asosiy majmua (to‘liq)", "Весь комплекс целиком", "Full main complex")}</option>
                      {spaces.map((sp) => (
                        <option key={sp.id} value={sp.id}>{sp.name} ({formatUZS(sp.price_per_day, lang)})</option>
                      ))}
                    </select>
                  </Field>

                  <Field label={tr("Kun / Davomiylik", "День / Длительность", "Day / Duration")} htmlFor={`opt-day-${idx}`}>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input id={`opt-day-${idx}`} type="number" min={1} max={31} className={`${fieldClass} tnum`} value={o.start_day} onChange={(e) => patchOpt(idx, { start_day: Math.min(31, Math.max(1, Number(e.target.value) || 1)) })} />
                      <input aria-label={tr("Davomiylik kun", "Длительность (дней)", "Duration days")} type="number" min={1} max={14} className={`${fieldClass} tnum`} value={o.duration_days} onChange={(e) => patchOpt(idx, { duration_days: Math.min(14, Math.max(1, Number(e.target.value) || 1)) })} />
                    </div>
                  </Field>

                  <Field label={tr("Xonalar bloki", "Блок номеров", "Room block")} htmlFor={`opt-rm-${idx}`}>
                    <input id={`opt-rm-${idx}`} type="number" min={0} max={5000} className={`${fieldClass} tnum`} value={o.required_rooms} onChange={(e) => patchOpt(idx, { required_rooms: Math.max(0, Number(e.target.value) || 0) })} />
                  </Field>
                </div>
              </div>
            );
          })}
        </div>

        {err && (
          <p role="alert" className="rounded-xl bg-bad-bg px-3.5 py-2.5 text-sm font-semibold text-bad">
            {err}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 border-t border-line pt-4">
          <button type="button" onClick={onClose} className={buttonSecondary}>{tr("Bekor qilish", "Отмена", "Cancel")}</button>
          <button type="submit" disabled={busy || venues.length === 0} className={buttonPrimary}>
            <IconShield /> {busy ? tr("Hisoblanmoqda…", "Расчёт…", "Calculating…") : tr("Taklifni yaratish", "Создать предложение", "Create proposal")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
