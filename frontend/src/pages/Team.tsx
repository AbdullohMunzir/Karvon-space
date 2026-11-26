import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError } from "../api/client";
import { addOrgMember, listOrgMembers, lookupInn } from "../api/endpoints";
import type { OrgMember } from "../api/types";
import { IconPlus, IconRefresh, IconShield, IconSpark, IconUsers } from "../components/Icons";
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
  buttonPrimary,
  buttonSecondary,
  fieldClass,
} from "../components/Ui";
import { formatUZS } from "../lib/format";
import { useAuth } from "../state/auth";
import { useI18n, type Lang } from "../state/i18n";

function orgRoleLabel(role: OrgMember["org_role"], lang: Lang): [string, "brand" | "info" | "ok" | "gold" | "sand"] {
  const map: Record<OrgMember["org_role"], [Record<Lang, string>, "brand" | "info" | "ok" | "gold" | "sand"]> = {
    planner: [{ uz: "Event Planner", ru: "Event Planner", en: "Event Planner" }, "info"],
    legal: [{ uz: "Yurist (Legal)", ru: "Юрист (Legal)", en: "Legal Counsel" }, "sand"],
    cfo: [{ uz: "Moliya direktori (CFO)", ru: "Фин. директор (CFO)", en: "CFO" }, "ok"],
    accountant: [{ uz: "Buxgalter", ru: "Бухгалтер", en: "Accountant" }, "gold"],
    agency_admin: [{ uz: "DMC Agentlik admini", ru: "Админ DMC-агентства", en: "DMC Agency Admin" }, "brand"],
  };
  const entry = map[role];
  return entry ? [entry[0][lang], entry[1]] : [role, "sand"];
}

export default function TeamPage() {
  const { user } = useAuth();
  const { lang, tr } = useI18n();
  const isPartner = user?.role === "partner";

  const [members, setMembers] = useState<OrgMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<ApiError | null>(null);
  const [filterInn, setFilterInn] = useState("");

  // Modal state
  const [open, setOpen] = useState(false);
  const [orgInn, setOrgInn] = useState("");
  const [orgName, setOrgName] = useState("");
  const [email, setEmail] = useState("");
  const [orgRole, setOrgRole] = useState<OrgMember["org_role"]>("planner");
  const [approvalLimit, setApprovalLimit] = useState(150_000_000);
  const [isAgency, setIsAgency] = useState(false);
  const [markupPct, setMarkupPct] = useState(0);
  const [innBusy, setInnBusy] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const loadMembers = useCallback(async (signal?: AbortSignal, innOverride?: string) => {
    if (isPartner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErr(null);
    try {
      const cleanInn = (innOverride ?? filterInn).trim();
      const items = await listOrgMembers(cleanInn || undefined, signal);
      setMembers(items);
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setErr(
          e instanceof ApiError
            ? e
            : new ApiError(0, "ERROR", tr("Jamoa ro‘yxatini yuklab bo‘lmadi.", "Не удалось загрузить список команды.", "Failed to load team list.")),
        );
      }
    } finally {
      setLoading(false);
    }
  }, [filterInn, isPartner, tr]);

  useEffect(() => {
    const ctl = new AbortController();
    void loadMembers(ctl.signal);
    return () => ctl.abort();
  }, [loadMembers]);

  const handleInnLookup = async () => {
    if (!/^\d{9}$/.test(orgInn.trim())) {
      setFormErr(tr("STIR aniq 9 ta raqamdan iborat bo‘lishi kerak.", "ИНН должен состоять ровно из 9 цифр.", "Tax ID must be exactly 9 digits."));
      return;
    }
    setInnBusy(true);
    setFormErr(null);
    try {
      const res = await lookupInn(orgInn.trim());
      setOrgName(res.org_name);
      if (res.is_agency) setIsAgency(true);
    } catch (e) {
      setFormErr(e instanceof ApiError ? e.message : tr("STIR ma’lumotini topib bo‘lmadi.", "Не удалось найти данные по ИНН.", "Could not look up Tax ID."));
    } finally {
      setInnBusy(false);
    }
  };

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    if (!/^\d{9}$/.test(orgInn.trim())) {
      return setFormErr(tr("STIR aniq 9 ta raqamdan iborat bo‘lishi kerak.", "ИНН должен состоять ровно из 9 цифр.", "Tax ID must be exactly 9 digits."));
    }
    if (orgName.trim().length < 2) {
      return setFormErr(tr("Tashkilot nomini kiriting.", "Введите название организации.", "Enter the organization name."));
    }
    if (email.trim().length < 3) {
      return setFormErr(tr("Xodim email yoki loginini kiriting.", "Введите email или логин сотрудника.", "Enter employee email or login."));
    }

    setSubmitBusy(true);
    try {
      const created = await addOrgMember({
        org_inn: orgInn.trim(),
        org_name: orgName.trim(),
        email: email.trim().toLowerCase(),
        org_role: orgRole,
        approval_limit: Math.max(0, Math.round(approvalLimit)),
        is_agency: isAgency,
        agency_markup_pct: isAgency ? Math.max(0, Math.min(50, markupPct)) : 0,
      });
      setMembers((prev) => [created, ...prev]);
      setOpen(false);
      setEmail("");
      setFormErr(null);
    } catch (e2) {
      setFormErr(e2 instanceof ApiError ? e2.message : tr("Xodimni qo‘shishda xatolik.", "Ошибка при добавлении сотрудника.", "Failed to add team member."));
    } finally {
      setSubmitBusy(false);
    }
  };

  if (isPartner) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow={tr("TASHKILOT & ROLLAR", "ОРГАНИЗАЦИЯ И РОЛИ", "ORGANIZATION & ROLES")} title={tr("Jamoa va Byudjet Limitlari", "Команда и бюджетные лимиты", "Team & Budget Limits")} />
        <EmptyState
          icon={<IconUsers />}
          title={tr("Bu bo‘lim tashkilotchilar jamoasi uchun", "Раздел для команды организаторов", "For organizer teams only")}
          description={tr(
            "Korporativ xodim rollari va tasdiqlash limitlari faqat tashkilotchi va admin hisoblari uchun ochiq.",
            "Корпоративные роли и лимиты согласования доступны только организаторам и администраторам.",
            "Corporate roles and approval limits are accessible only to organizers and admins.",
          )}
        />
      </div>
    );
  }

  const agencyCount = members.filter((m) => m.is_agency).length;
  const cfoCount = members.filter((m) => m.org_role === "cfo").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={tr("TASHKILOT & ROLLAR", "ОРГАНИЗАЦИЯ И РОЛИ", "ORGANIZATION & ROLES")}
        title={tr("Jamoa va Byudjet Limitlari", "Команда и бюджетные лимиты", "Team & Budget Limits")}
        subtitle={tr(
          "Korporativ rollar (Planner, Yurist, CFO, Buxgalter), tasdiqlash limitlari va DMC agentlik ustamalari.",
          "Корпоративные роли (Planner, Юрист, CFO, Бухгалтер), лимиты согласования и наценки DMC-агентств.",
          "Corporate roles (Planner, Legal, CFO, Accountant), approval limits, and DMC agency markups.",
        )}
        actions={
          <>
            <button type="button" onClick={() => void loadMembers()} className={buttonSecondary}>
              <IconRefresh /> {tr("Yangilash", "Обновить", "Refresh")}
            </button>
            <button
              type="button"
              onClick={() => {
                setFormErr(null);
                setOpen(true);
              }}
              className={buttonPrimary}
            >
              <IconPlus /> {tr("Xodim qo‘shish", "Добавить сотрудника", "Add member")}
            </button>
          </>
        }
      />

      {err && <ErrorBox error={err} onRetry={() => void loadMembers()} />}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatSparkCard
          icon={<IconUsers />}
          label={tr("Tashkilot a’zolari", "Участники организации", "Organization members")}
          value={String(members.length)}
          hint={tr("Biriktirilgan xodimlar", "Привязанные сотрудники", "Assigned staff")}
          tone="peach"
        />
        <StatSparkCard
          icon={<IconShield />}
          label={tr("CFO tasdiqlovchilar", "Согласующие CFO", "CFO approvers")}
          value={String(cfoCount)}
          hint={tr("Moliya nazorati rollari", "Роли финансового контроля", "Financial control roles")}
          tone="ok"
        />
        <StatSparkCard
          icon={<IconSpark />}
          label={tr("DMC / Agentlik profillari", "Профили DMC / агентств", "DMC / Agency profiles")}
          value={String(agencyCount)}
          hint={tr("Komission ustama bilan", "С комиссионной наценкой", "With agency markup")}
          tone="gold"
        />
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-[220px] flex-1">
            <input
              className={fieldClass}
              placeholder={tr("STIR bo‘yicha filtrlash (9 raqam)…", "Фильтр по ИНН (9 цифр)…", "Filter by Tax ID (9 digits)…")}
              value={filterInn}
              onChange={(e) => setFilterInn(e.target.value)}
            />
          </div>
          <button type="button" onClick={() => void loadMembers(undefined, filterInn)} className={buttonSecondary}>
            {tr("Filtrlash", "Фильтр", "Filter")}
          </button>
          {filterInn && (
            <button
              type="button"
              onClick={() => {
                setFilterInn("");
                void loadMembers(undefined, "");
              }}
              className={buttonSecondary}
            >
              {tr("Tozalash", "Сбросить", "Clear")}
            </button>
          )}
        </div>
      </Card>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : members.length === 0 ? (
        <EmptyState
          icon={<IconUsers />}
          title={tr("Jamoa a’zolari hali qo‘shilmagan", "Участники команды ещё не добавлены", "No team members added yet")}
          description={tr(
            "Kompaniya xodimlarini qo‘shib, har biriga rol (Planner, Legal, CFO) va maksimal tasdiqlash byudjetini belgilang.",
            "Добавьте сотрудников компании и назначьте каждому роль (Planner, Legal, CFO) и лимит бюджета согласования.",
            "Add company members and configure each role (Planner, Legal, CFO) and approval budget limit.",
          )}
          action={
            <button type="button" onClick={() => setOpen(true)} className={buttonPrimary}>
              <IconPlus /> {tr("Birinchi xodimni qo‘shish", "Добавить первого сотрудника", "Add first member")}
            </button>
          }
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-line bg-page text-[11px] font-bold uppercase tracking-wider text-ink2">
                <tr>
                  <th className="px-5 py-3.5">{tr("Xodim", "Сотрудник", "Employee")}</th>
                  <th className="px-4 py-3.5">{tr("Tashkilot / STIR", "Организация / ИНН", "Organization / Tax ID")}</th>
                  <th className="px-4 py-3.5">{tr("Rol", "Роль", "Role")}</th>
                  <th className="px-4 py-3.5">{tr("Tasdiqlash limiti", "Лимит согласования", "Approval limit")}</th>
                  <th className="px-5 py-3.5">{tr("Agentlik (DMC)", "Агентство (DMC)", "Agency (DMC)")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {members.map((m) => {
                  const [roleLabel, roleTone] = orgRoleLabel(m.org_role, lang);
                  return (
                    <tr key={m.id} className="hover:bg-page/70">
                      <td className="px-5 py-4">
                        <p className="font-semibold text-ink">{m.full_name}</p>
                        <p className="text-xs text-ink2">{m.email}</p>
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-semibold text-ink">{m.org_name}</p>
                        <p className="tnum text-xs text-ink2">{tr("STIR", "ИНН", "INN")}: {m.org_inn}</p>
                      </td>
                      <td className="px-4 py-4">
                        <Badge tone={roleTone}>{roleLabel}</Badge>
                      </td>
                      <td className="tnum px-4 py-4 font-bold text-ink">
                        {m.approval_limit > 0 ? formatUZS(m.approval_limit, lang) : tr("Cheklanmagan", "Без лимита", "Unlimited")}
                      </td>
                      <td className="px-5 py-4">
                        {m.is_agency ? (
                          <Badge tone="brand">DMC +{m.agency_markup_pct}%</Badge>
                        ) : (
                          <span className="text-xs text-ink2">{tr("Oddiy korporativ", "Корпоративный", "Standard corporate")}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={tr("Jamoaga xodim qo‘shish", "Добавить сотрудника в команду", "Add team member")}
        subtitle={tr(
          "Tizimda ro‘yxatdan o‘tgan foydalanuvchi emaili va tashkilot STIR’ini kiriting.",
          "Укажите email зарегистрированного пользователя и ИНН организации.",
          "Enter a registered user email and organization Tax ID (INN).",
        )}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleAddMember} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr("Tashkilot STIR (9 raqam)", "ИНН организации (9 цифр)", "Organization Tax ID (9 digits)")} htmlFor="tm-inn">
              <div className="flex gap-2">
                <input
                  id="tm-inn"
                  maxLength={9}
                  className={`${fieldClass} tnum`}
                  placeholder="309123456"
                  value={orgInn}
                  onChange={(e) => setOrgInn(e.target.value.replace(/\D/g, "").slice(0, 9))}
                />
                <button
                  type="button"
                  onClick={handleInnLookup}
                  disabled={innBusy || orgInn.length !== 9}
                  className={`${buttonSecondary} shrink-0 px-3 text-xs`}
                >
                  <IconSpark className="h-3.5 w-3.5 text-brand" /> {innBusy ? "…" : tr("Topish", "Найти", "Find")}
                </button>
              </div>
            </Field>
            <Field label={tr("Tashkilot nomi", "Название организации", "Organization name")} htmlFor="tm-org">
              <input id="tm-org" className={fieldClass} placeholder={tr("Kompaniya MChJ", "ООО Компания", "Company LLC")} value={orgName} onChange={(e) => setOrgName(e.target.value)} />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr("Xodim email / logini", "Email / логин сотрудника", "Employee email / login")} htmlFor="tm-email">
              <input id="tm-email" className={fieldClass} placeholder="cfo@kompaniya.uz" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label={tr("Tashkilotdagi roli", "Роль в организации", "Organization role")} htmlFor="tm-role">
              <select
                id="tm-role"
                className={fieldClass}
                value={orgRole}
                onChange={(e) => setOrgRole(e.target.value as OrgMember["org_role"])}
              >
                <option value="planner">{orgRoleLabel("planner", lang)[0]}</option>
                <option value="legal">{orgRoleLabel("legal", lang)[0]}</option>
                <option value="cfo">{orgRoleLabel("cfo", lang)[0]}</option>
                <option value="accountant">{orgRoleLabel("accountant", lang)[0]}</option>
                <option value="agency_admin">{orgRoleLabel("agency_admin", lang)[0]}</option>
              </select>
            </Field>
          </div>

          <Field
            label={tr("Tasdiqlash byudjet limiti (so‘m)", "Лимит бюджета согласования (сум)", "Approval budget limit (UZS)")}
            htmlFor="tm-limit"
            hint={tr("0 = limit qo‘yilmagan", "0 = без лимита", "0 = unlimited")}
          >
            <input
              id="tm-limit"
              type="number"
              min={0}
              className={`${fieldClass} tnum`}
              value={approvalLimit}
              onChange={(e) => setApprovalLimit(Math.max(0, Number(e.target.value) || 0))}
            />
          </Field>

          <div className="rounded-2xl border border-line bg-page p-4">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink">
              <input
                type="checkbox"
                checked={isAgency}
                onChange={(e) => setIsAgency(e.target.checked)}
                className="h-4 w-4 accent-brand"
              />
              {tr("DMC / Event-agentlik rejimi (mijoz smetasiga ustama)", "Режим DMC / Event-агентства (наценка на смету клиента)", "DMC / Event agency mode (client quote markup)")}
            </label>
            {isAgency && (
              <div className="mt-3 max-w-xs">
                <Field label={tr("Agentlik ustamasi (%)", "Наценка агентства (%)", "Agency markup (%)")} htmlFor="tm-markup">
                  <input
                    id="tm-markup"
                    type="number"
                    min={0}
                    max={50}
                    step={0.5}
                    className={`${fieldClass} tnum`}
                    value={markupPct}
                    onChange={(e) => setMarkupPct(Math.max(0, Math.min(50, Number(e.target.value) || 0)))}
                  />
                </Field>
              </div>
            )}
          </div>

          {formErr && <p role="alert" className="text-xs font-semibold text-bad">{formErr}</p>}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={buttonSecondary}>{tr("Bekor qilish", "Отмена", "Cancel")}</button>
            <button type="submit" disabled={submitBusy} className={buttonPrimary}>
              {submitBusy ? tr("Qo‘shilmoqda…", "Добавление…", "Adding…") : tr("Jamoaga qo‘shish", "Добавить в команду", "Add to team")}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
