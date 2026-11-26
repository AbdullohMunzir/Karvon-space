import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError } from "../api/client";
import { changePassword, getProfile, lookupInn, updateProfile } from "../api/endpoints";
import type { UserProfile } from "../api/types";
import { IconCheck, IconShield, IconSpark, IconUser } from "../components/Icons";
import {
  Badge,
  Card,
  ErrorBox,
  Field,
  PageHeader,
  Skeleton,
  buttonPrimary,
  buttonSecondary,
  fieldClass,
} from "../components/Ui";
import { useI18n, type Lang } from "../state/i18n";

function roleLabel(role: string, lang: Lang): string {
  const map: Record<string, Record<Lang, string>> = {
    organizer: { uz: "Tashkilotchi", ru: "Организатор", en: "Organizer" },
    partner: { uz: "Hamkor", ru: "Партнёр", en: "Partner" },
    admin: { uz: "Administrator", ru: "Администратор", en: "Administrator" },
  };
  return map[role]?.[lang] ?? role;
}

export default function ProfilePage() {
  const { lang, tr } = useI18n();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<ApiError | null>(null);

  // Profil formasi
  const [fullName, setFullName] = useState("");
  const [orgName, setOrgName] = useState("");
  const [orgInn, setOrgInn] = useState("");
  const [phone, setPhone] = useState("");
  const [innBusy, setInnBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  // Parol almashtirish
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passBusy, setPassBusy] = useState(false);
  const [passMsg, setPassMsg] = useState<string | null>(null);
  const [passErr, setPassErr] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setErr(null);
    try {
      const p = await getProfile(signal);
      setProfile(p);
      setFullName(p.full_name);
      setOrgName(p.org_name ?? "");
      setOrgInn(p.org_inn ?? "");
      setPhone(p.phone ?? "");
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setErr(
          e instanceof ApiError
            ? e
            : new ApiError(0, "ERROR", tr("Profil ma’lumotlarini yuklab bo‘lmadi.", "Не удалось загрузить данные профиля.", "Failed to load profile.")),
        );
      }
    } finally {
      setLoading(false);
    }
  }, [tr]);

  useEffect(() => {
    const ctl = new AbortController();
    void load(ctl.signal);
    return () => ctl.abort();
  }, [load]);

  const handleInnLookup = async () => {
    const clean = orgInn.trim();
    if (!/^\d{9}$/.test(clean)) {
      setSaveErr(tr("STIR aniq 9 ta raqamdan iborat bo‘lishi kerak.", "ИНН должен состоять ровно из 9 цифр.", "Tax ID must be exactly 9 digits."));
      return;
    }
    setInnBusy(true);
    setSaveErr(null);
    try {
      const res = await lookupInn(clean);
      setOrgName(res.org_name);
    } catch (e) {
      setSaveErr(e instanceof ApiError ? e.message : tr("STIR ma’lumotini topib bo‘lmadi.", "Не удалось найти данные по ИНН.", "Could not look up Tax ID."));
    } finally {
      setInnBusy(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSaveErr(null);
    setSaveMsg(null);
    if (fullName.trim().length < 2) {
      return setSaveErr(tr("Ism va familiyani kiriting.", "Укажите имя и фамилию.", "Enter your full name."));
    }
    if (orgInn.trim() && !/^\d{9}$/.test(orgInn.trim())) {
      return setSaveErr(
        tr(
          "STIR bo‘sh qoldirilishi yoki aniq 9 ta raqamdan iborat bo‘lishi kerak.",
          "ИНН можно оставить пустым или указать ровно 9 цифр.",
          "Tax ID must be empty or exactly 9 digits.",
        ),
      );
    }

    setSaveBusy(true);
    try {
      const updated = await updateProfile({
        full_name: fullName.trim(),
        org_name: orgName.trim(),
        org_inn: orgInn.trim(),
        phone: phone.trim(),
      });
      setProfile(updated);
      setSaveMsg(tr("Profil ma’lumotlari muvaffaqiyatli saqlandi.", "Данные профиля успешно сохранены.", "Profile details saved successfully."));
    } catch (e2) {
      setSaveErr(e2 instanceof ApiError ? e2.message : tr("Profilni saqlashda xatolik.", "Ошибка сохранения профиля.", "Failed to save profile."));
    } finally {
      setSaveBusy(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPassErr(null);
    setPassMsg(null);
    if (!currentPassword) return setPassErr(tr("Amaldagi parolni kiriting.", "Введите текущий пароль.", "Enter your current password."));
    if (newPassword.length < 10 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      return setPassErr(
        tr(
          "Yangi parol kamida 10 belgidan iborat bo‘lib, harf va raqam qatnashishi kerak.",
          "Новый пароль — от 10 символов, с буквами и цифрами.",
          "New password must be at least 10 characters with letters and digits.",
        ),
      );
    }
    if (newPassword !== confirmPassword) {
      return setPassErr(tr("Yangi parol tasdig‘i mos kelmadi.", "Подтверждение нового пароля не совпадает.", "New password confirmation does not match."));
    }

    setPassBusy(true);
    try {
      const res = await changePassword({ current_password: currentPassword, new_password: newPassword });
      setPassMsg(res.message);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (e2) {
      setPassErr(e2 instanceof ApiError ? e2.message : tr("Parolni o‘zgartirishda xatolik.", "Ошибка при смене пароля.", "Failed to change password."));
    } finally {
      setPassBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={tr("SHAXSIY HISOB", "ЛИЧНЫЙ КАБИНЕТ", "PERSONAL ACCOUNT")}
        title={tr("Profil va Xavfsizlik", "Профиль и безопасность", "Profile & Security")}
        subtitle={tr(
          "Tashkilot rekvizitlari, STIR bog‘lash, parolni yangilash va barcha faol sessiyalarni boshqarish.",
          "Реквизиты организации, привязка ИНН, смена пароля и управление активными сессиями.",
          "Organization details, Tax ID linking, password updates, and active session management.",
        )}
      />

      {err && <ErrorBox error={err} onRetry={() => void load()} />}

      {loading ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Skeleton className="h-80" />
          <Skeleton className="h-80" />
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <div className="mb-5 flex items-center justify-between gap-3 border-b border-line pb-4">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-peach text-brand">
                  <IconUser className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-ink">{tr("Shaxsiy va kompaniya ma’lumotlari", "Личные данные и компания", "Personal & company info")}</h2>
                  <p className="text-xs text-ink2">{profile?.email}</p>
                </div>
              </div>
              {profile && <Badge tone="brand">{roleLabel(profile.role, lang)}</Badge>}
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <Field label={tr("Ism va familiya", "Имя и фамилия", "Full name")} htmlFor="pr-name">
                <input id="pr-name" className={fieldClass} value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </Field>

              <Field label={tr("Telefon raqami", "Номер телефона", "Phone number")} htmlFor="pr-phone">
                <input id="pr-phone" className={fieldClass} placeholder="+998 90 123 45 67" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={tr("Tashkilot STIR (9 raqam)", "ИНН организации (9 цифр)", "Organization Tax ID (9 digits)")} htmlFor="pr-inn">
                  <div className="flex gap-2">
                    <input
                      id="pr-inn"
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

                <Field label={tr("Kompaniya nomi", "Название компании", "Company name")} htmlFor="pr-org">
                  <input id="pr-org" className={fieldClass} placeholder={tr("Kompaniya MChJ", "ООО Компания", "Company LLC")} value={orgName} onChange={(e) => setOrgName(e.target.value)} />
                </Field>
              </div>

              {saveErr && <p role="alert" className="rounded-xl bg-bad-bg p-3 text-xs font-semibold text-bad">{saveErr}</p>}
              {saveMsg && (
                <p className="flex items-center gap-1.5 rounded-xl bg-ok-bg p-3 text-xs font-semibold text-ok">
                  <IconCheck className="h-4 w-4 shrink-0" /> {saveMsg}
                </p>
              )}

              <div className="flex justify-end">
                <button type="submit" disabled={saveBusy} className={buttonPrimary}>
                  {saveBusy ? tr("Saqlanmoqda…", "Сохранение…", "Saving…") : tr("O‘zgarishlarni saqlash", "Сохранить изменения", "Save changes")}
                </button>
              </div>
            </form>
          </Card>

          <div className="space-y-5">
            <Card>
              <div className="mb-5 flex items-center gap-3 border-b border-line pb-4">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-sand text-ink">
                  <IconShield className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-ink">{tr("Parolni yangilash", "Смена пароля", "Update password")}</h2>
                  <p className="text-xs text-ink2">{tr("Kamida 10 belgi, harf va raqam qatnashishi shart.", "Минимум 10 символов, буквы и цифры.", "Min 10 characters with letters and digits.")}</p>
                </div>
              </div>

              <form onSubmit={handleChangePassword} className="space-y-4">
                <Field label={tr("Amaldagi parol", "Текущий пароль", "Current password")} htmlFor="pr-cur-pass">
                  <input
                    id="pr-cur-pass"
                    type="password"
                    autoComplete="current-password"
                    className={fieldClass}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                </Field>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={tr("Yangi parol", "Новый пароль", "New password")} htmlFor="pr-new-pass">
                    <input
                      id="pr-new-pass"
                      type="password"
                      autoComplete="new-password"
                      className={fieldClass}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                  </Field>
                  <Field label={tr("Parolni tasdiqlang", "Подтвердите пароль", "Confirm password")} htmlFor="pr-conf-pass">
                    <input
                      id="pr-conf-pass"
                      type="password"
                      autoComplete="new-password"
                      className={fieldClass}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                  </Field>
                </div>

                {passErr && <p role="alert" className="rounded-xl bg-bad-bg p-3 text-xs font-semibold text-bad">{passErr}</p>}
                {passMsg && (
                  <p className="flex items-center gap-1.5 rounded-xl bg-ok-bg p-3 text-xs font-semibold text-ok">
                    <IconCheck className="h-4 w-4 shrink-0" /> {passMsg}
                  </p>
                )}

                <div className="flex justify-end">
                  <button type="submit" disabled={passBusy} className={buttonPrimary}>
                    {passBusy ? tr("Yangilanmoqda…", "Обновление…", "Updating…") : tr("Parolni o‘zgartirish", "Изменить пароль", "Change password")}
                  </button>
                </div>
              </form>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
