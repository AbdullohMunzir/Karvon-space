import { useCallback, useEffect, useState, type FormEvent } from "react";
import { API_URL, ApiError } from "../api/client";
import {
  adminCreatePartnerAccount,
  adminExpireStaleBookings,
  adminGeneratePartnerInvite,
  adminGetCashflow,
  adminListPartnerApplications,
  adminReviewPartnerApplication,
  deleteVenueMedia,
  getAdminOverview,
  getVenueMedia,
  getVenues,
  resetDemo,
  uploadVenueMedia,
} from "../api/endpoints";
import type {
  AdminInviteOut,
  AdminOverview,
  CashflowSummary,
  PartnerApplication,
  PartnerApplicationReviewOut,
  VenueListItem,
  VenueMediaItem,
} from "../api/types";
import {
  IconBuilding,
  IconCheck,
  IconClock,
  IconClose,
  IconCopy,
  IconRefresh,
  IconShield,
  IconSpark,
  IconUpload,
  IconUsers,
  IconWallet,
} from "../components/Icons";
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

export default function AdminPage() {
  const { user } = useAuth();
  const { lang, tr } = useI18n();
  const isAdmin = user?.role === "admin";

  const [tab, setTab] = useState<"apps" | "partners" | "media" | "ops">("apps");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [cashflow, setCashflow] = useState<CashflowSummary | null>(null);
  const [apps, setApps] = useState<PartnerApplication[]>([]);
  const [venues, setVenues] = useState<VenueListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Arizani ko'rib chiqish natijasi
  const [reviewResult, setReviewResult] = useState<PartnerApplicationReviewOut | null>(null);
  const [reviewBusyId, setReviewBusyId] = useState<number | null>(null);

  // Yangi hamkor hisobi + Telegram invite
  const [paEmail, setPaEmail] = useState("");
  const [paPass, setPaPass] = useState("");
  const [paName, setPaName] = useState("");
  const [paPhone, setPaPhone] = useState("");
  const [paVenueId, setPaVenueId] = useState("");
  const [paBusy, setPaBusy] = useState(false);
  const [paErr, setPaErr] = useState<string | null>(null);
  const [inviteVenueId, setInviteVenueId] = useState("");
  const [inviteOut, setInviteOut] = useState<AdminInviteOut | null>(null);

  // Media yuklash
  const [mediaVenueId, setMediaVenueId] = useState("");
  const [mediaItems, setMediaItems] = useState<VenueMediaItem[]>([]);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaTitle, setMediaTitle] = useState("");
  const [mediaKind, setMediaKind] = useState<"photo" | "floorplan" | "brochure">("photo");
  const [mediaCover, setMediaCover] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);

  // Operatsiyalar
  const [expireBusy, setExpireBusy] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErr(null);
    try {
      const [ov, cf, ap, vl] = await Promise.all([
        getAdminOverview(signal),
        adminGetCashflow(signal),
        adminListPartnerApplications(signal),
        getVenues({}, signal),
      ]);
      setOverview(ov);
      setCashflow(cf);
      setApps(ap);
      setVenues(vl.items);
      const firstId = vl.items[0]?.id ?? "";
      setPaVenueId((p) => p || firstId);
      setInviteVenueId((p) => p || firstId);
      setMediaVenueId((p) => p || firstId);
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setErr(
          e instanceof ApiError
            ? e
            : new ApiError(0, "ERROR", tr("Admin ma’lumotlarini yuklab bo‘lmadi.", "Не удалось загрузить данные админа.", "Failed to load admin data.")),
        );
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin, tr]);

  useEffect(() => {
    const ctl = new AbortController();
    void loadAll(ctl.signal);
    return () => ctl.abort();
  }, [loadAll]);

  useEffect(() => {
    if (!isAdmin || !mediaVenueId || tab !== "media") return;
    const ctl = new AbortController();
    getVenueMedia(mediaVenueId, ctl.signal)
      .then((items) => setMediaItems(items))
      .catch(() => setMediaItems([]));
    return () => ctl.abort();
  }, [isAdmin, mediaVenueId, tab]);

  const handleReviewApp = async (appId: number, decision: "approved" | "rejected") => {
    setReviewBusyId(appId);
    setNotice(null);
    try {
      const res = await adminReviewPartnerApplication(appId, {
        decision,
        review_note:
          decision === "approved"
            ? tr("Admin tomonidan tasdiqlandi", "Одобрено администратором", "Approved by admin")
            : tr("Rad etildi", "Отклонено", "Rejected"),
        create_web_account: decision === "approved",
      });
      setReviewResult(res);
      setApps((prev) => prev.map((a) => (a.id === appId ? res.application : a)));
      const ov = await getAdminOverview();
      setOverview(ov);
    } catch (e) {
      setNotice(e instanceof ApiError ? e.message : tr("Arizani ko‘rib chiqishda xatolik.", "Ошибка при рассмотрении заявки.", "Failed to review application."));
    } finally {
      setReviewBusyId(null);
    }
  };

  const handleCreatePartnerAccount = async (e: FormEvent) => {
    e.preventDefault();
    setPaErr(null);
    setNotice(null);
    if (!paVenueId) return setPaErr(tr("Obyekt (maydon) tanlang.", "Выберите объект (площадку).", "Select a property/venue."));
    setPaBusy(true);
    try {
      const res = await adminCreatePartnerAccount({
        email: paEmail.trim(),
        password: paPass,
        full_name: paName.trim(),
        phone: paPhone.trim() || undefined,
        entities: [{ kind: "venue", id: paVenueId }],
      });
      setNotice(
        `${tr("Hamkor hisobi yaratildi", "Аккаунт партнёра создан", "Partner account created")}: ${res.user.email} (${res.entities.map((x) => x.name).join(", ")})`,
      );
      setPaEmail("");
      setPaPass("");
      setPaName("");
      setPaPhone("");
      const ov = await getAdminOverview();
      setOverview(ov);
    } catch (e2) {
      setPaErr(e2 instanceof ApiError ? e2.message : tr("Hamkor hisobi yaratishda xatolik.", "Ошибка создания аккаунта партнёра.", "Failed to create partner account."));
    } finally {
      setPaBusy(false);
    }
  };

  const handleGenerateInvite = async () => {
    if (!inviteVenueId) return;
    setNotice(null);
    try {
      const res = await adminGeneratePartnerInvite(inviteVenueId);
      setInviteOut(res);
    } catch (e) {
      setNotice(e instanceof ApiError ? e.message : tr("Invite kod yaratib bo‘lmadi.", "Не удалось создать код приглашения.", "Failed to generate invite code."));
    }
  };

  const handleUploadMedia = async (e: FormEvent) => {
    e.preventDefault();
    if (!mediaVenueId || !mediaFile) return;
    setMediaBusy(true);
    setNotice(null);
    try {
      const created = await uploadVenueMedia(mediaVenueId, mediaFile, {
        title: mediaTitle.trim(),
        kind: mediaKind,
        is_cover: mediaCover,
      });
      setMediaItems((prev) => [created, ...prev]);
      setMediaFile(null);
      setMediaTitle("");
      setMediaCover(false);
      setNotice(tr("Media fayl muvaffaqiyatli yuklandi.", "Медиафайл успешно загружен.", "Media file uploaded successfully."));
    } catch (e2) {
      setNotice(e2 instanceof ApiError ? e2.message : tr("Fayl yuklashda xatolik.", "Ошибка загрузки файла.", "Failed to upload file."));
    } finally {
      setMediaBusy(false);
    }
  };

  const handleDeleteMedia = async (mediaId: number) => {
    try {
      await deleteVenueMedia(mediaVenueId, mediaId);
      setMediaItems((prev) => prev.filter((x) => x.id !== mediaId));
    } catch (e) {
      setNotice(e instanceof ApiError ? e.message : tr("Media o‘chirishda xatolik.", "Ошибка удаления медиа.", "Failed to delete media."));
    }
  };

  const handleExpireStale = async () => {
    setExpireBusy(true);
    setNotice(null);
    try {
      const res = await adminExpireStaleBookings();
      setNotice(
        res.expired_count > 0
          ? tr(
              `${res.expired_count} ta muddati o‘tgan Soft Hold / pending bron bekor qilindi.`,
              `Отменено просроченных броней (Soft Hold / pending): ${res.expired_count}.`,
              `Expired ${res.expired_count} stale Soft Hold / pending booking(s).`,
            )
          : tr("Muddati o‘tgan bronlar topilmadi.", "Просроченные брони не найдены.", "No stale bookings found."),
      );
      const ov = await getAdminOverview();
      setOverview(ov);
    } catch (e) {
      setNotice(e instanceof ApiError ? e.message : tr("Tekshiruvda xatolik.", "Ошибка проверки.", "Failed to run SLA sweep."));
    } finally {
      setExpireBusy(false);
    }
  };

  const handleDemoReset = async () => {
    setResetBusy(true);
    try {
      await resetDemo();
      setResetConfirmOpen(false);
      setNotice(tr("Demo ma’lumotlar bazasi boshlang‘ich holatga qaytarildi.", "Демо-база данных сброшена к исходному состоянию.", "Demo database reset to initial state."));
      await loadAll();
    } catch (e) {
      setNotice(e instanceof ApiError ? e.message : tr("Demo reset o‘chirilgan yoki xatolik yuz berdi.", "Демо-сброс отключён или произошла ошибка.", "Demo reset failed or is disabled."));
      setResetConfirmOpen(false);
    } finally {
      setResetBusy(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow={tr("ADMINISTRATOR", "АДМИНИСТРАТОР", "ADMINISTRATION")} title={tr("Platforma Boshqaruv Markazi", "Центр управления платформой", "Platform Control Center")} />
        <EmptyState
          icon={<IconShield />}
          title={tr("Faqat Administratorlar uchun", "Только для администраторов", "Administrators only")}
          description={tr(
            "Platforma GMV ko‘rsatkichlari, hamkor arizalarini tasdiqlash va tizim sozlamalari faqat Admin roli uchun ochiq.",
            "Показатели GMV, одобрение партнёров и системные настройки доступны только администраторам.",
            "Platform GMV metrics, partner approvals, and system operations are restricted to Admins.",
          )}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={tr("ADMINISTRATOR", "АДМИНИСТРАТОР", "ADMINISTRATION")}
        title={tr("Platforma Boshqaruv Markazi", "Центр управления платформой", "Platform Control Center")}
        subtitle={tr(
          "Umumiy GMV va komissiya, hamkor arizalari, yangi hamkor hisoblari, zal rasmlari va SLA tozalash.",
          "Общий GMV и комиссия, заявки партнёров, аккаунты партнёров, медиафайлы площадок и SLA-очистка.",
          "Gross GMV and fees, partner onboarding applications, accounts, venue media, and SLA sweep.",
        )}
        actions={
          <button type="button" onClick={() => void loadAll()} className={buttonSecondary}>
            <IconRefresh /> {tr("Yangilash", "Обновить", "Refresh")}
          </button>
        }
      />

      {err && <ErrorBox error={err} onRetry={() => void loadAll()} />}
      {notice && (
        <div className="flex items-center gap-2 rounded-2xl border border-brand/25 bg-peach/50 px-4 py-3 text-sm font-semibold text-ink">
          <IconSpark className="text-brand" /> {notice}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatSparkCard
          icon={<IconWallet />}
          label={tr("Tasdiqlangan GMV", "Подтверждённый GMV", "Approved GMV")}
          value={formatUZS(overview?.approved_gmv ?? 0, lang)}
          hint={`${overview?.approved_bookings ?? 0} ${tr("ta tasdiqlangan bron", "подтв. броней", "approved bookings")}`}
          tone="peach"
        />
        <StatSparkCard
          icon={<IconSpark />}
          label={tr("Pilot komissiya & Reklama", "Пилот-комиссия и реклама", "Pilot fee & Promoted model")}
          value={formatUZS(overview?.approved_commission_revenue ?? cashflow?.net_commission_earned ?? 0, lang)}
          hint={
            cashflow
              ? `${tr("0% pilot komissiya · Top joylashuv obunasi · Invoys", "0% пилот · Топ-подписка · Счета", "0% pilot fee · Promoted plan · Collected")}: ${formatUZS(cashflow.collected_total, lang)}`
              : tr(
                  "0% pilot komissiya · Top joylashuv obunasi (keyin 2–3%)",
                  "0% пилот-комиссия · Топ-подписка (позже 2–3%)",
                  "0% pilot fee · Promoted placement plan (later 2–3%)",
                )
          }
          tone="ok"
        />
        <StatSparkCard
          icon={<IconBuilding />}
          label={tr("Maydonlar bazasi", "База площадок", "Venue catalog")}
          value={`${overview?.verified_venues ?? 0} / ${overview?.total_venues ?? 0}`}
          hint={`${overview?.demo_venues ?? 0} ${tr("ta demo maydon", "демо-площадок", "demo venues")}`}
          tone="gold"
        />
        <StatSparkCard
          icon={<IconUsers />}
          label={tr("Foydalanuvchilar", "Пользователи", "Users")}
          value={`${overview?.total_organizers ?? 0} ${tr("tashk.", "орг.", "org.")} · ${overview?.total_partner_accounts ?? 0} ${tr("hamk.", "партн.", "part.")}`}
          hint={`${overview?.pending_dispatches ?? 0} ${tr("ta javob kutilmoqda", "ожидают ответа", "pending dispatches")}`}
          tone="sand"
        />
      </div>

      <Tabs
        items={[
          { id: "apps", label: tr("Hamkor arizalari", "Заявки партнёров", "Partner apps"), count: apps.length },
          { id: "partners", label: tr("Hamkor hisobi & Bot", "Аккаунт и бот", "Accounts & Bot") },
          { id: "media", label: tr("Maydon mediasi", "Медиа площадок", "Venue media") },
          { id: "ops", label: tr("SLA & Tizim", "SLA и система", "SLA & System") },
        ]}
        active={tab}
        onChange={setTab}
        label={tr("Admin bo‘limlari", "Разделы админа", "Admin sections")}
      />

      {loading ? (
        <Skeleton className="h-44" />
      ) : tab === "apps" ? (
        apps.length === 0 ? (
          <EmptyState
            icon={<IconBuilding />}
            title={tr("Hamkor arizalari hozircha yo‘q", "Заявок партнёров пока нет", "No partner applications yet")}
            description={tr(
              "Yangi mehmonxona yoki zal hamkorlikka ariza yuborganda shu yerda ko‘rinadi va 1 klikda tasdiqlanadi.",
              "Новые заявки от отелей и площадок появятся здесь для одобрения в 1 клик.",
              "Applications from new hotels or venues will appear here for 1-click review.",
            )}
          />
        ) : (
          <div className="space-y-3">
            {apps.map((a) => (
              <Card key={a.id} className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold text-ink">{a.entity_name}</span>
                    <Badge tone={a.status === "approved" ? "ok" : a.status === "rejected" ? "bad" : "gold"}>
                      {a.status === "approved"
                        ? tr("Tasdiqlangan", "Одобрено", "Approved")
                        : a.status === "rejected"
                          ? tr("Rad etilgan", "Отклонено", "Rejected")
                          : tr("Kutilmoqda", "На проверке", "Pending")}
                    </Badge>
                    <Badge tone="sand">{a.entity_kind}</Badge>
                  </div>
                  <p className="text-xs text-ink2">
                    {a.company_name} ({tr("STIR", "ИНН", "INN")}: {a.org_inn}) · {a.city} · {a.applicant_name} ({a.email}, {a.phone})
                  </p>
                  <p className="tnum text-xs font-semibold text-ink">
                    {tr("Sig‘im", "Вместимость", "Capacity")}: {a.capacity} {tr("kishi", "чел.", "guests")} · {tr("Kunlik narx", "Цена в день", "Daily price")}: {formatUZS(a.price_per_day, lang)}
                  </p>
                </div>

                {a.status === "pending" && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={reviewBusyId === a.id}
                      onClick={() => void handleReviewApp(a.id, "approved")}
                      className={`${buttonPrimary} min-h-9 px-3.5 text-xs`}
                    >
                      <IconCheck className="h-3.5 w-3.5" /> {tr("Tasdiqlash va hisob ochish", "Одобрить и открыть аккаунт", "Approve & create account")}
                    </button>
                    <button
                      type="button"
                      disabled={reviewBusyId === a.id}
                      onClick={() => void handleReviewApp(a.id, "rejected")}
                      className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-bad/30 bg-bad-bg px-3 text-xs font-semibold text-bad"
                    >
                      <IconClose className="h-3.5 w-3.5" /> {tr("Rad etish", "Отклонить", "Reject")}
                    </button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )
      ) : tab === "partners" ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <h2 className="text-base font-bold text-ink">{tr("Yangi veb-hamkor hisobi yaratish", "Создать аккаунт веб-партнёра", "Create new partner web account")}</h2>
            <p className="mt-1 text-xs text-ink2">
              {tr(
                "Hamkor `/partner` kabinetiga kirishi uchun login, parol va bog‘lanadigan maydonni tanlang.",
                "Укажите логин, пароль и привяжите площадку для доступа в кабинет `/partner`.",
                "Set login, password, and linked property for access to the `/partner` portal.",
              )}
            </p>
            <form onSubmit={handleCreatePartnerAccount} className="mt-4 space-y-3.5">
              <Field label={tr("Maydon (Zal)", "Площадка (Зал)", "Venue")} htmlFor="adm-p-venue">
                <select id="adm-p-venue" className={fieldClass} value={paVenueId} onChange={(e) => setPaVenueId(e.target.value)}>
                  {venues.map((v) => (
                    <option key={v.id} value={v.id}>{v.name} ({v.city})</option>
                  ))}
                </select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={tr("Hamkor F.I.Sh", "ФИО партнёра", "Partner full name")} htmlFor="adm-p-name">
                  <input id="adm-p-name" required className={fieldClass} value={paName} onChange={(e) => setPaName(e.target.value)} />
                </Field>
                <Field label={tr("Telefon", "Телефон", "Phone")} htmlFor="adm-p-phone">
                  <input id="adm-p-phone" className={fieldClass} placeholder="+998 90 …" value={paPhone} onChange={(e) => setPaPhone(e.target.value)} />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Email" htmlFor="adm-p-email">
                  <input id="adm-p-email" type="email" required className={fieldClass} placeholder="zal@hotel.uz" value={paEmail} onChange={(e) => setPaEmail(e.target.value)} />
                </Field>
                <Field label={tr("Parol (kamida 10 belgi)", "Пароль (мин. 10 символов)", "Password (min 10 chars)")} htmlFor="adm-p-pass">
                  <input id="adm-p-pass" type="password" required className={fieldClass} value={paPass} onChange={(e) => setPaPass(e.target.value)} />
                </Field>
              </div>
              {paErr && <p role="alert" className="text-xs font-semibold text-bad">{paErr}</p>}
              <div className="flex justify-end">
                <button type="submit" disabled={paBusy} className={buttonPrimary}>
                  {paBusy ? tr("Yaratilmoqda…", "Создание…", "Creating…") : tr("Hamkor hisobini yaratish", "Создать аккаунт партнёра", "Create partner account")}
                </button>
              </div>
            </form>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-base font-bold text-ink">{tr("Telegram Bot ulanish kodi (HMAC Invite)", "Код привязки Telegram-бота (HMAC Invite)", "Telegram Bot Pairing Code (HMAC Invite)")}</h2>
            <p className="text-xs text-ink2">
              {tr("Hamkor menejerga bir martalik `/start ...` havolasini yaratib bering.", "Сгенерируйте одноразовую команду `/start ...` для менеджера партнёра.", "Generate a one-time `/start ...` pairing command for a partner manager.")}
            </p>
            <Field label={tr("Obyektni tanlang", "Выберите объект", "Select venue")} htmlFor="adm-inv-v">
              <select id="adm-inv-v" className={fieldClass} value={inviteVenueId} onChange={(e) => setInviteVenueId(e.target.value)}>
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>{v.name} ({v.id})</option>
                ))}
              </select>
            </Field>
            <button type="button" onClick={handleGenerateInvite} className={buttonSecondary}>
              <IconSpark /> {tr("/start kodini yaratish", "Создать /start код", "Generate /start code")}
            </button>
            {inviteOut && (
              <div className="rounded-2xl border border-line bg-page p-4">
                <p className="text-xs font-bold text-ink">{inviteOut.entity_name}</p>
                <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-card px-3 py-2">
                  <code className="truncate font-mono text-xs text-brand">{inviteOut.start_command}</code>
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard.writeText(inviteOut.start_command)}
                    className="text-xs font-semibold text-ink2 hover:text-brand"
                  >
                    <IconCopy className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </Card>
        </div>
      ) : tab === "media" ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <Card className="space-y-4 lg:col-span-5">
            <h2 className="text-base font-bold text-ink">{tr("Maydon uchun rasm / sxema yuklash", "Загрузить фото / план площадки", "Upload venue photo / floorplan")}</h2>
            <form onSubmit={handleUploadMedia} className="space-y-3.5">
              <Field label={tr("Maydon", "Площадка", "Venue")} htmlFor="adm-m-v">
                <select id="adm-m-v" className={fieldClass} value={mediaVenueId} onChange={(e) => setMediaVenueId(e.target.value)}>
                  {venues.map((v) => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </select>
              </Field>
              <Field label={tr("Fayl turi", "Тип файла", "File type")} htmlFor="adm-m-k">
                <select id="adm-m-k" className={fieldClass} value={mediaKind} onChange={(e) => setMediaKind(e.target.value as "photo" | "floorplan" | "brochure")}>
                  <option value="photo">{tr("Zal fotosurati (JPEG/PNG/WEBP)", "Фото зала (JPEG/PNG/WEBP)", "Hall photo (JPEG/PNG/WEBP)")}</option>
                  <option value="floorplan">{tr("Zal rejasi / Sxema", "План зала / Схема", "Hall floorplan")}</option>
                  <option value="brochure">{tr("Taqdimot / PDF broshyura", "Презентация / PDF брошюра", "Presentation / PDF brochure")}</option>
                </select>
              </Field>
              <Field label={tr("Sarlavha", "Заголовок", "Title")} htmlFor="adm-m-t">
                <input id="adm-m-t" className={fieldClass} placeholder={tr("Asosiy plenar zal", "Главный пленарный зал", "Main plenary hall")} value={mediaTitle} onChange={(e) => setMediaTitle(e.target.value)} />
              </Field>
              <Field label={tr("Fayl tanlang (maks. 10 MB)", "Выберите файл (макс. 10 МБ)", "Select file (max 10 MB)")} htmlFor="adm-m-f">
                <input
                  id="adm-m-f"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="block w-full text-xs text-ink2 file:mr-3 file:rounded-xl file:border-0 file:bg-peach file:px-3.5 file:py-2 file:font-semibold file:text-brand"
                  onChange={(e) => setMediaFile(e.target.files?.[0] ?? null)}
                />
              </Field>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
                <input type="checkbox" checked={mediaCover} onChange={(e) => setMediaCover(e.target.checked)} className="h-4 w-4 accent-brand" />
                {tr("Asosiy muqova rasmi sifatida belgilash", "Сделать основным фото обложки", "Set as primary cover image")}
              </label>
              <button type="submit" disabled={mediaBusy || !mediaFile} className={`${buttonPrimary} w-full`}>
                <IconUpload /> {mediaBusy ? tr("Yuklanmoqda…", "Загрузка…", "Uploading…") : tr("Faylni yuklash", "Загрузить файл", "Upload file")}
              </button>
            </form>
          </Card>

          <Card className="space-y-3 lg:col-span-7">
            <h2 className="text-base font-bold text-ink">{tr("Yuklangan media", "Загруженные медиафайлы", "Uploaded media")} ({mediaItems.length})</h2>
            {mediaItems.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-ink2">
                {tr("Ushbu maydon uchun qo‘shimcha media fayllar hali yuklanmagan.", "Для этой площадки медиафайлы ещё не загружены.", "No additional media uploaded for this venue yet.")}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {mediaItems.map((mItem) => (
                  <div key={mItem.id} className="overflow-hidden rounded-2xl border border-line bg-page">
                    {mItem.content_type.startsWith("image/") ? (
                      <img src={`${API_URL}${mItem.url}`} alt={mItem.title || tr("Maydon rasmi", "Фото площадки", "Venue photo")} className="h-36 w-full object-cover" />
                    ) : (
                      <div className="grid h-36 place-items-center bg-sand text-xs font-bold text-ink2">{tr("PDF Hujjat", "PDF Документ", "PDF Document")}</div>
                    )}
                    <div className="flex items-center justify-between gap-2 p-3">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-ink">{mItem.title || mItem.kind}</p>
                        <p className="text-[11px] text-ink2">{mItem.is_cover ? tr("Muqova", "Обложка", "Cover") : mItem.kind}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMedia(mItem.id)}
                        className="text-xs font-semibold text-bad hover:underline"
                      >
                        {tr("O‘chirish", "Удалить", "Delete")}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          <Card className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-gold-bg text-gold"><IconClock /></span>
              <div>
                <h2 className="text-base font-bold text-ink">{tr("Muddati o‘tgan bronlarni tozalash (SLA Sweep)", "Очистка просроченных броней (SLA Sweep)", "Stale Booking Cleanup (SLA Sweep)")}</h2>
                <p className="text-xs text-ink2">
                  {tr(
                    "48 soatlik Soft Hold yoki muddati tugagan pending bronlarni yopib, kalendarni bo‘shatadi.",
                    "Закрывает просроченные Soft Hold (48ч) и pending-брони, освобождая календарь.",
                    "Expires stale 48h Soft Holds and pending bookings, releasing calendar slots.",
                  )}
                </p>
              </div>
            </div>
            <button type="button" onClick={handleExpireStale} disabled={expireBusy} className={buttonPrimary}>
              {expireBusy ? tr("Tekshirilmoqda…", "Проверка…", "Checking…") : tr("SLA tekshiruvini ishga tushirish", "Запустить SLA-проверку", "Run SLA sweep")}
            </button>
          </Card>

          <Card className="space-y-3 border-bad/25">
            <h2 className="text-base font-bold text-ink">{tr("Demo bazani boshlang‘ich holatga qaytarish", "Сброс демо-базы к исходному состоянию", "Reset demo database")}</h2>
            <p className="text-xs text-ink2">
              {tr(
                "Faqat `DEMO_RESET_ENABLED=true` yoqilgan demo serverda demo bronlar va kalendarni qayta yuklaydi (foydalanuvchi hisoblari o‘chmaydi).",
                "Перезагружает демо-брони и календарь только на сервере с `DEMO_RESET_ENABLED=true` (аккаунты сохраняются).",
                "Reloads demo bookings and calendar when `DEMO_RESET_ENABLED=true` (user accounts are preserved).",
              )}
            </p>
            <button type="button" onClick={() => setResetConfirmOpen(true)} className={buttonSecondary}>
              {tr("Demo ma’lumotlarni tiklash", "Восстановить демо-данные", "Restore demo data")}
            </button>
          </Card>
        </div>
      )}

      <Modal
        open={Boolean(reviewResult)}
        onClose={() => setReviewResult(null)}
        title={tr("Hamkor arizasi natijasi", "Результат рассмотрения заявки", "Partner application outcome")}
        maxWidth="max-w-md"
      >
        {reviewResult && (
          <div className="space-y-3 text-sm">
            <p className="font-semibold text-ink">{tr("Obyekt ID", "ID объекта", "Entity ID")}: <code className="font-mono text-brand">{reviewResult.created_entity_id ?? "—"}</code></p>
            {reviewResult.temp_password && (
              <div className="rounded-xl bg-page p-3">
                <p className="text-xs text-ink2">{tr("Yangi hamkor vaqtinchalik paroli:", "Временный пароль нового партнёра:", "New partner temporary password:")}</p>
                <p className="mt-1 font-mono font-bold text-ink">{reviewResult.temp_password}</p>
              </div>
            )}
            {reviewResult.telegram_start_command && (
              <div className="rounded-xl bg-page p-3">
                <p className="text-xs text-ink2">{tr("Telegram bot ulash buyrug‘i:", "Команда привязки Telegram-бота:", "Telegram bot pairing command:")}</p>
                <p className="mt-1 break-all font-mono text-xs font-bold text-brand">{reviewResult.telegram_start_command}</p>
              </div>
            )}
            <div className="flex justify-end">
              <button type="button" onClick={() => setReviewResult(null)} className={buttonPrimary}>{tr("Tushunarli", "Понятно", "Got it")}</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        title={tr("Demo bazani qayta yuklaysizmi?", "Перезагрузить демо-базу?", "Reset demo database?")}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-ink2">
            {tr("Barcha demo bronlar va kalendar sloti boshlang‘ich holatiga qaytadi. Davom etasizmi?", "Все демо-брони и слоты календаря вернутся в исходное состояние. Продолжить?", "All demo bookings and calendar slots will revert to initial seed state. Continue?")}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResetConfirmOpen(false)} className={buttonSecondary}>{tr("Bekor qilish", "Отмена", "Cancel")}</button>
            <button type="button" onClick={handleDemoReset} disabled={resetBusy} className={buttonPrimary}>
              {resetBusy ? tr("Qayta yuklanmoqda…", "Перезагрузка…", "Resetting…") : tr("Ha, tiklash", "Да, сбросить", "Yes, reset")}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
