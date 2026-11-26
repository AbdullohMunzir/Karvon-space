import { useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { ApiError } from "../api/client";
import { decidePublicProposal, getPublicProposal } from "../api/endpoints";
import type { Proposal } from "../api/types";
import { IconCheck, IconShield, IconWarn } from "../components/Icons";
import { ProposalStatus } from "../components/StatusBadge";
import { Badge, Card, ErrorBox, Field, Skeleton, buttonPrimary, buttonSecondary, fieldClass } from "../components/Ui";
import { useAsync } from "../hooks/useAsync";
import { formatInt, formatUZS } from "../lib/format";
import { LangSwitcher, formatCategoryLabel, useI18n } from "../state/i18n";

/** Ro'yxatdan o'tmagan Moliya Direktori (CFO) uchun 1-klik tasdiqlash oynasi (/p/:shareToken). */
export default function PublicProposalPage() {
  const { shareToken = "" } = useParams();
  const { lang, tr } = useI18n();
  const q = useAsync((s) => getPublicProposal(shareToken, s), [shareToken]);
  const [selectedOptId, setSelectedOptId] = useState<number | null>(null);
  const [cfoName, setCfoName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [decided, setDecided] = useState<Proposal | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const prop = decided ?? q.data;
  const effectiveOptId = selectedOptId ?? prop?.selected_option_id ?? prop?.options[0]?.id ?? null;
  const alreadyDecided = prop && (prop.status === "approved" || prop.status === "converted");

  const sendDecision = async (decision: "approved" | "changes_requested", e?: FormEvent) => {
    e?.preventDefault();
    setErr(null);
    if (cfoName.trim().length < 2) {
      setErr(
        tr(
          "Tasdiqlovchi rahbar / CFO ism-familiyasini kiriting.",
          "Укажите ФИО утверждающего руководителя / CFO.",
          "Enter the approving executive / CFO full name.",
        ),
      );
      return;
    }
    if (decision === "approved" && !effectiveOptId) {
      setErr(tr("Tasdiqlash uchun variantlardan birini tanlang.", "Выберите один из вариантов для утверждения.", "Select an option to approve."));
      return;
    }
    setBusy(true);
    try {
      const updated = await decidePublicProposal(shareToken, {
        decision,
        selected_option_id: effectiveOptId,
        cfo_name: cfoName.trim(),
        note: note.trim(),
      });
      setDecided(updated);
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : tr("Qarorni saqlashda xatolik yuz berdi.", "Ошибка при сохранении решения.", "Failed to save decision."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-page">
      <header className="bg-espresso text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand p-1.5">
              <img src="/karvon-mark-white.svg" alt="" className="h-full w-full" />
            </div>
            <div>
              <p className="font-display text-base font-bold tracking-wide">KARVON</p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/65">
                {tr("Korporativ Tasdiqlash Havolasi · Loginsiz", "Корпоративное согласование · без входа", "Corporate Approval Link · No Login")}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-card p-0.5 text-ink">
              <LangSwitcher compact />
            </div>
            <Badge tone="brand" className="bg-white/15 text-white">
              <IconShield className="h-3.5 w-3.5" /> {tr("Server tasdiqlagan smeta", "Смета проверена сервером", "Server-verified quote")}
            </Badge>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8">
        {q.error && !prop && <ErrorBox error={q.error} onRetry={q.reload} />}
        {!prop && !q.error && <Skeleton className="h-96" />}

        {prop && (
          <div className="space-y-6">
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="mono text-xs font-semibold text-brand">{prop.id}</span>
                    <ProposalStatus status={prop.status} />
                  </div>
                  <h1 className="mt-2 text-2xl font-bold text-ink">{prop.title}</h1>
                  <p className="mt-1 text-sm text-ink2">
                    {tr("Buyurtmachi", "Заказчик", "Client")}: <span className="font-semibold text-ink">{prop.org_name}</span> ({tr("STIR", "ИНН", "INN")}:{" "}
                    <span className="mono">{prop.org_inn}</span>) · {formatCategoryLabel(prop.event_format, lang)} ·{" "}
                    <span className="tnum font-semibold text-ink">{formatInt(prop.delegates)} {tr("delegat", "делегатов", "delegates")}</span>
                  </p>
                </div>
                {prop.expires_at && (
                  <div className="rounded-xl border border-line bg-page px-3.5 py-2 text-right">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-ink2">
                      {tr("Amal qilish muddati", "Срок действия", "Valid until")}
                    </p>
                    <p className="mono text-xs font-bold text-ink">{prop.expires_at.slice(0, 10)}</p>
                  </div>
                )}
              </div>

              {prop.cfo_name && (
                <div
                  role="status"
                  className={`mt-4 rounded-xl border p-4 ${
                    prop.status === "changes_requested"
                      ? "border-gold/30 bg-gold-bg text-gold"
                      : "border-ok/30 bg-ok-bg text-ok"
                  }`}
                >
                  <p className="flex items-center gap-2 text-sm font-bold">
                    <IconCheck />
                    {prop.status === "changes_requested"
                      ? `${tr("Tuzatish so‘raldi", "Запрошены правки", "Changes requested")} — ${prop.cfo_name}`
                      : `${tr("Rasmiy tasdiqlandi", "Официально утверждено", "Officially approved")} — ${prop.cfo_name}`}
                  </p>
                  {prop.cfo_decision_note && <p className="mt-1 text-xs">{prop.cfo_decision_note}</p>}
                </div>
              )}
            </Card>

            {/* Selectable Venue Comparison Grid */}
            <div className={`grid gap-4 ${prop.options.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
              {prop.options.map((opt) => {
                const picked = effectiveOptId === opt.id;
                const rb = opt.snapshot?.room_block;
                const bd = opt.snapshot?.breakdown;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={Boolean(alreadyDecided)}
                    onClick={() => setSelectedOptId(opt.id)}
                    className={`card-elevated flex flex-col justify-between rounded-2xl border-2 bg-card p-5 text-left transition ${
                      picked ? "border-brand ring-2 ring-brand/15" : "border-line hover:border-copper/50"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <Badge tone={picked ? "brand" : "sand"}>{opt.label}</Badge>
                        {picked && <span className="text-xs font-bold text-brand">{tr("Tanlangan", "Выбрано", "Selected")}</span>}
                      </div>
                      <h2 className="mt-3 text-lg font-bold text-ink">{opt.venue_name}</h2>
                      <p className="mt-0.5 text-xs text-ink2">
                        {opt.city} · <span className="mono">{opt.date_start}</span> · {opt.duration_days}{" "}
                        {tr("kun", opt.duration_days === 1 ? "день" : "дня", opt.duration_days === 1 ? "day" : "days")}
                      </p>

                      <div className="mt-4 rounded-xl bg-page p-3.5">
                        <p className="text-[11px] font-semibold uppercase text-ink2">
                          {tr("Jami (12% QQS bilan)", "Итого (с НДС 12%)", "Total (incl. 12% VAT)")}
                        </p>
                        <p className="tnum mt-0.5 text-2xl font-bold text-ink">{formatUZS(opt.total_price, lang)}</p>
                        <p className="tnum mt-1 text-xs font-semibold text-brand">
                          {tr("1 delegatga", "На 1 делегата", "Per delegate")}: {formatUZS(opt.per_delegate_cost, lang)}
                        </p>
                      </div>

                      <dl className="mt-4 space-y-1.5 text-xs">
                        {bd && (
                          <>
                            <div className="flex justify-between"><dt className="text-ink2">{tr("Zal", "Зал", "Hall")}</dt><dd className="tnum font-semibold">{formatUZS(bd.hall_cost, lang)}</dd></div>
                            {bd.room_block_cost > 0 && <div className="flex justify-between"><dt className="text-ink2">{tr("Xonalar bloki", "Блок номеров", "Room block")}</dt><dd className="tnum font-semibold">{formatUZS(bd.room_block_cost, lang)}</dd></div>}
                            {bd.expo_cost > 0 && <div className="flex justify-between"><dt className="text-ink2">{tr("Ekspo", "Экспо", "Expo")}</dt><dd className="tnum font-semibold">{formatUZS(bd.expo_cost, lang)}</dd></div>}
                            {bd.addons_cost > 0 && <div className="flex justify-between"><dt className="text-ink2">{tr("Xizmatlar", "Услуги", "Services")}</dt><dd className="tnum font-semibold">{formatUZS(bd.addons_cost, lang)}</dd></div>}
                          </>
                        )}
                        <div className="flex justify-between border-t border-line pt-1.5"><dt className="text-ink2">{tr("QQS (12%)", "НДС (12%)", "VAT (12%)")}</dt><dd className="tnum font-semibold">{formatUZS(opt.vat_amount, lang)}</dd></div>
                      </dl>

                      {rb && rb.required_rooms > 0 && (
                        <p className="mt-3 rounded-lg bg-sand/70 px-2.5 py-2 text-[11px] text-ink2">
                          {tr("Xonalar", "Номера", "Rooms")} ({rb.covered_rooms}): {rb.allocations.map((a) => `${a.hotel_name} (${a.rooms})`).join(" + ")}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {!alreadyDecided && (
              <Card>
                <h2 className="text-base font-bold text-ink">
                  {tr("Rahbariyat / Moliya direktori qarori", "Решение руководства / Финансового директора", "Executive / CFO decision")}
                </h2>
                <p className="mt-1 text-xs text-ink2">
                  {tr(
                    "Yuqoridan ma’qul variantni belgilang va ismingizni kiriting. Qaror darhol tashkilotchining kabinetida ko‘rinadi.",
                    "Выберите подходящий вариант выше и укажите ваше имя. Решение сразу появится в кабинете организатора.",
                    "Select a preferred option above and enter your name. Your decision immediately appears in the organizer’s workspace.",
                  )}
                </p>

                <form onSubmit={(e) => sendDecision("approved", e)} className="mt-4 grid gap-4 sm:grid-cols-2" noValidate>
                  <Field label={tr("Moliya direktori / Rahbar F.I.Sh.", "ФИО финансового директора / руководителя", "CFO / Executive full name")} htmlFor="cfo-name">
                    <input
                      id="cfo-name"
                      className={fieldClass}
                      placeholder={tr("Masalan: Azizbek Tursunov", "Например: Азизбек Турсунов", "e.g. Azizbek Tursunov")}
                      value={cfoName}
                      onChange={(e) => setCfoName(e.target.value)}
                    />
                  </Field>
                  <Field label={tr("Izoh (ixtiyoriy)", "Комментарий (необязательно)", "Note (optional)")} htmlFor="cfo-note">
                    <input
                      id="cfo-note"
                      className={fieldClass}
                      placeholder={tr("Byudjet tasdiqlandi, 48s band qilinsin", "Бюджет утверждён, поставить на 48ч холд", "Budget approved, place 48h hold")}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </Field>

                  {err && (
                    <p role="alert" className="sm:col-span-2 flex items-center gap-2 rounded-xl bg-bad-bg px-3.5 py-2.5 text-sm font-semibold text-bad">
                      <IconWarn /> {err}
                    </p>
                  )}

                  <div className="sm:col-span-2 flex flex-wrap gap-3">
                    <button type="submit" disabled={busy} className={buttonPrimary}>
                      <IconCheck /> {busy ? tr("Saqlanmoqda…", "Сохранение…", "Saving…") : tr("Tanlangan variantni tasdiqlash", "Утвердить выбранный вариант", "Approve selected option")}
                    </button>
                    <button type="button" disabled={busy} onClick={() => sendDecision("changes_requested")} className={buttonSecondary}>
                      {tr("Tuzatish so‘rash", "Запросить правки", "Request changes")}
                    </button>
                  </div>
                </form>
              </Card>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
