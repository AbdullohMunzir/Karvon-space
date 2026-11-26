import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ApiError, contractHtmlUrl } from "../api/client";
import {
  adminGetCashflow,
  adminListPayouts,
  adminRecordPayment,
  adminSettlePayout,
  listInvoiceMilestones,
  listInvoices,
} from "../api/endpoints";
import type { CashflowSummary, Invoice, PartnerPayout, PaymentMilestone } from "../api/types";
import {
  IconCheck,
  IconClock,
  IconDocument,
  IconExternal,
  IconRefresh,
  IconSearch,
  IconWallet,
} from "../components/Icons";
import { InvoiceStatus, MilestoneStatus, getVendorLabel } from "../components/StatusBadge";
import {
  Badge,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Modal,
  PageHeader,
  ProgressBar,
  Skeleton,
  StatSparkCard,
  Tabs,
  buttonPrimary,
  buttonSecondary,
  fieldClass,
} from "../components/Ui";
import { formatUZS } from "../lib/format";
import { useAuth } from "../state/auth";
import { useI18n, type Lang } from "../state/i18n";

function providerLabel(provider: string, lang: Lang): string {
  const map: Record<string, Record<Lang, string>> = {
    bank_transfer: {
      uz: "Bank o‘tkazmasi (Hisob raqam)",
      ru: "Банковский перевод (р/с)",
      en: "Bank transfer (IBAN / Acc)",
    },
    payme: { uz: "Payme Business", ru: "Payme Business", en: "Payme Business" },
    click: { uz: "Click Business", ru: "Click Business", en: "Click Business" },
    uzum: { uz: "Uzum Bank", ru: "Uzum Bank", en: "Uzum Bank" },
  };
  return map[provider]?.[lang] ?? provider;
}

function payoutStatusInfo(status: string, lang: Lang): [string, "gold" | "info" | "ok" | "sand"] {
  if (status === "pending") {
    return [lang === "ru" ? "Ожидается" : lang === "en" ? "Pending" : "Kutilmoqda", "gold"];
  }
  if (status === "scheduled") {
    return [lang === "ru" ? "Запланировано" : lang === "en" ? "Scheduled" : "Rejalashtirilgan", "info"];
  }
  if (status === "paid") {
    return [lang === "ru" ? "Выплачено" : lang === "en" ? "Paid" : "To‘lab berilgan", "ok"];
  }
  return [status, "sand"];
}

export default function FinancePage() {
  const { user } = useAuth();
  const { lang, tr } = useI18n();
  const isAdmin = user?.role === "admin";
  const isPartner = user?.role === "partner";

  const [tab, setTab] = useState<"invoices" | "payouts">("invoices");
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [cashflow, setCashflow] = useState<CashflowSummary | null>(null);
  const [payouts, setPayouts] = useState<PartnerPayout[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<ApiError | null>(null);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Tanlangan invoys modali
  const [selectedInv, setSelectedInv] = useState<Invoice | null>(null);
  const [milestones, setMilestones] = useState<PaymentMilestone[]>([]);
  const [msLoading, setMsLoading] = useState(false);

  // Admin to'lov qayd etish
  const [payProvider, setPayProvider] = useState<"bank_transfer" | "payme" | "click" | "uzum">("bank_transfer");
  const [payRef, setPayRef] = useState("");
  const [payAmount, setPayAmount] = useState(0);
  const [payNote, setPayNote] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  const [payErr, setPayErr] = useState<string | null>(null);

  // Admin payout to'lash
  const [settleTarget, setSettleTarget] = useState<PartnerPayout | null>(null);
  const [settleRef, setSettleRef] = useState("");
  const [settleBusy, setSettleBusy] = useState(false);
  const [settleErr, setSettleErr] = useState<string | null>(null);

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    if (isPartner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErr(null);
    try {
      const invs = await listInvoices(signal);
      setInvoices(invs);
      if (isAdmin) {
        const [cf, po] = await Promise.all([adminGetCashflow(signal), adminListPayouts(undefined, signal)]);
        setCashflow(cf);
        setPayouts(po);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setErr(
          e instanceof ApiError
            ? e
            : new ApiError(0, "ERROR", tr("Moliya ma’lumotlarini yuklab bo‘lmadi.", "Не удалось загрузить финансовые данные.", "Failed to load finance data.")),
        );
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin, isPartner, tr]);

  useEffect(() => {
    const ctl = new AbortController();
    void loadAll(ctl.signal);
    return () => ctl.abort();
  }, [loadAll]);

  const openInvoice = async (inv: Invoice) => {
    setSelectedInv(inv);
    setPayAmount(Math.max(1000, inv.balance_due || inv.total_amount));
    setPayRef(`BNK-${inv.id}-${Date.now().toString().slice(-4)}`);
    setPayNote("");
    setPayErr(null);
    setMsLoading(true);
    try {
      const items = await listInvoiceMilestones(inv.id);
      setMilestones(items);
    } catch {
      setMilestones([]);
    } finally {
      setMsLoading(false);
    }
  };

  const handleRecordPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedInv) return;
    setPayErr(null);
    if (payRef.trim().length < 3) {
      return setPayErr(tr("To‘lov hujjati raqami kamida 3 belgi bo‘lsin.", "Номер платёжного документа — мин. 3 символа.", "Payment reference must be at least 3 characters."));
    }
    if (payAmount <= 0) {
      return setPayErr(tr("To‘lov summasi 0 dan katta bo‘lishi kerak.", "Сумма платежа должна быть больше 0.", "Payment amount must be greater than 0."));
    }

    setPayBusy(true);
    try {
      const updated = await adminRecordPayment(selectedInv.id, {
        provider: payProvider,
        external_ref: payRef.trim(),
        amount: Math.round(payAmount),
        note: payNote.trim(),
      });
      setSelectedInv(updated);
      setPayAmount(Math.max(0, updated.balance_due));
      const [invs, ms, cf, po] = await Promise.all([
        listInvoices(),
        listInvoiceMilestones(updated.id),
        isAdmin ? adminGetCashflow() : Promise.resolve(null),
        isAdmin ? adminListPayouts() : Promise.resolve([]),
      ]);
      setInvoices(invs);
      setMilestones(ms);
      if (cf) setCashflow(cf);
      if (isAdmin) setPayouts(po);
    } catch (e2) {
      setPayErr(e2 instanceof ApiError ? e2.message : tr("To‘lovni qayd etishda xatolik.", "Ошибка при регистрации платежа.", "Failed to record payment."));
    } finally {
      setPayBusy(false);
    }
  };

  const handleSettlePayout = async (e: FormEvent) => {
    e.preventDefault();
    if (!settleTarget) return;
    setSettleErr(null);
    if (settleRef.trim().length < 3) {
      return setSettleErr(tr("To‘lov topshiriqnomasi raqami kamida 3 belgi bo‘lsin.", "Номер платёжного поручения — мин. 3 символа.", "Transfer reference must be at least 3 characters."));
    }
    setSettleBusy(true);
    try {
      await adminSettlePayout(settleTarget.id, settleRef.trim());
      setSettleTarget(null);
      setSettleRef("");
      const [po, cf] = await Promise.all([adminListPayouts(), adminGetCashflow()]);
      setPayouts(po);
      setCashflow(cf);
    } catch (e2) {
      setSettleErr(e2 instanceof ApiError ? e2.message : tr("Payout tasdiqlashda xatolik.", "Ошибка при подтверждении выплаты.", "Failed to settle payout."));
    } finally {
      setSettleBusy(false);
    }
  };

  const totals = useMemo(() => {
    if (cashflow) {
      return {
        invoiced: cashflow.invoiced_total,
        collected: cashflow.collected_total,
        outstanding: cashflow.outstanding_receivables,
        fourthLabel: tr("Sof platforma komissiyasi", "Чистая комиссия платформы", "Net platform commission"),
        fourthValue: formatUZS(cashflow.net_commission_earned, lang),
        fourthHint: `${tr("Kutilayotgan payout", "Ожидаемые выплаты", "Pending payouts")}: ${formatUZS(cashflow.partner_payouts_pending, lang)}`,
      };
    }
    const invoiced = invoices.reduce((s, i) => s + i.total_amount, 0);
    const collected = invoices.reduce((s, i) => s + i.paid_amount, 0);
    const outstanding = invoices.reduce((s, i) => s + i.balance_due, 0);
    return {
      invoiced,
      collected,
      outstanding,
      fourthLabel: tr("Faol invoyslar", "Активные счета", "Active invoices"),
      fourthValue: String(invoices.length),
      fourthHint: `${invoices.filter((i) => i.status === "paid").length} ${tr("ta to‘liq to‘langan", "полностью оплачено", "fully paid")}`,
    };
  }, [cashflow, invoices, lang, tr]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return invoices.filter((i) => {
      if (statusFilter !== "all" && i.status !== statusFilter) return false;
      if (!query) return true;
      return (
        i.id.toLowerCase().includes(query) ||
        i.booking_id.toLowerCase().includes(query) ||
        i.org_name.toLowerCase().includes(query) ||
        i.org_inn.includes(query)
      );
    });
  }, [invoices, q, statusFilter]);

  if (isPartner) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={tr("MOLIYA & INVOYS", "ФИНАНСЫ И СЧЕТА", "FINANCE & INVOICING")}
          title={tr("Moliya va Bosqichli To‘lovlar", "Финансы и этапная оплата", "Finance & Milestone Payments")}
          subtitle={tr(
            "Hamkor hisobi uchun to‘lovlar va sof tushumlar Hamkor portali ichida yuritiladi.",
            "Выплаты и чистый доход партнёров ведутся внутри Партнёрского портала.",
            "Partner payouts and net revenues are managed inside the Partner Portal.",
          )}
        />
        <EmptyState
          icon={<IconWallet />}
          title={tr("Hamkor moliya bo‘limiga o‘ting", "Перейдите в финансы партнёра", "Open Partner Finance")}
          description={tr(
            "Tashkilotchi invoyslari maxfiylik sababli hamkorlarga ko‘rsatilmaydi. O‘z to‘lovlaringizni Hamkor portalida ko‘rishingiz mumkin.",
            "Счета организаторов скрыты от партнёров по условиям конфиденциальности. Свои выплаты можно отслеживать в Партнёрском портале.",
            "Organizer invoices are private and hidden from partners. You can view your payouts inside the Partner Portal.",
          )}
          action={<Link to="/partner" className={buttonPrimary}>{tr("Hamkor portaliga o‘tish", "В Партнёрский портал", "Go to Partner Portal")}</Link>}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={tr("MOLIYA & INVOYS", "ФИНАНСЫ И СЧЕТА", "FINANCE & INVOICING")}
        title={tr("Moliya va Bosqichli To‘lovlar", "Финансы и этапная оплата", "Finance & Milestone Payments")}
        subtitle={tr(
          "Barcha hisob-fakturalar, 30/50/20 to‘lov jadvali, to‘lov qaydnomalari va admin cashflow xulosasi.",
          "Все счета-фактуры, график оплаты 30/50/20, реестр платежей и сводка cashflow.",
          "All invoices, 30/50/20 payment schedules, transaction logs, and admin cashflow overview.",
        )}
        actions={
          <button type="button" onClick={() => void loadAll()} className={buttonSecondary}>
            <IconRefresh /> {tr("Yangilash", "Обновить", "Refresh")}
          </button>
        }
      />

      {err && <ErrorBox error={err} onRetry={() => void loadAll()} />}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatSparkCard
          icon={<IconDocument />}
          label={tr("Jami invoys summasi", "Общая сумма счетов", "Total invoiced")}
          value={formatUZS(totals.invoiced, lang)}
          hint={`${invoices.length} ${tr("ta hisob-faktura", "счетов-фактур", "invoices")}`}
          tone="peach"
        />
        <StatSparkCard
          icon={<IconCheck />}
          label={tr("Kelib tushgan to‘lov", "Поступило оплат", "Collected")}
          value={formatUZS(totals.collected, lang)}
          hint={
            totals.invoiced > 0
              ? `${Math.round((totals.collected / totals.invoiced) * 100)}% ${tr("yig‘ildi", "собрано", "collected")}`
              : tr("Hali to‘lov yo‘q", "Платежей пока нет", "No payments yet")
          }
          tone="ok"
        />
        <StatSparkCard
          icon={<IconClock />}
          label={tr("Kutilayotgan qoldiq", "Ожидаемый остаток", "Outstanding due")}
          value={formatUZS(totals.outstanding, lang)}
          hint={tr("Debitorlik qarzdorligi", "Дебиторская задолженность", "Accounts receivable")}
          tone="gold"
        />
        <StatSparkCard
          icon={<IconWallet />}
          label={totals.fourthLabel}
          value={totals.fourthValue}
          hint={totals.fourthHint}
          tone="sand"
        />
      </div>

      {isAdmin && (
        <Tabs
          items={[
            { id: "invoices", label: tr("Hisob-fakturalar", "Счета-фактуры", "Invoices"), count: invoices.length },
            { id: "payouts", label: tr("Hamkor payoutlari", "Выплаты партнёрам", "Partner payouts"), count: payouts.length },
          ]}
          active={tab}
          onChange={setTab}
          label={tr("Moliya bo‘limlari", "Финансовые разделы", "Finance sections")}
        />
      )}

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : tab === "invoices" ? (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-[220px] flex-1">
                <IconSearch className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink2" />
                <input
                  type="search"
                  className={`${fieldClass} pl-10`}
                  placeholder={tr("Invoys ID, bron raqami, kompaniya yoki STIR…", "ID счёта, номер брони, компания или ИНН…", "Invoice ID, booking ref, company, or Tax ID…")}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
              <select
                aria-label={tr("Invoys holati", "Статус счёта", "Invoice status")}
                className={`${fieldClass} sm:w-56 shrink-0`}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">{tr("Barcha holatlar", "Все статусы", "All statuses")}</option>
                <option value="issued">{tr("Chiqarilgan", "Выставлен", "Issued")}</option>
                <option value="partially_paid">{tr("Qisman to‘langan", "Частично оплачен", "Partially paid")}</option>
                <option value="paid">{tr("To‘liq to‘langan", "Оплачен полностью", "Paid")}</option>
                <option value="cancelled">{tr("Bekor qilingan", "Отменён", "Cancelled")}</option>
              </select>
            </div>
          </Card>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<IconWallet />}
              title={tr("Hisob-faktura topilmadi", "Счета-фактуры не найдены", "No invoices found")}
              description={tr(
                "Bron tafsilotlari sahifasidan («Moliya & 30/50/20» tabi) istalgan bron uchun invoys chiqarishingiz mumkin.",
                "Вы можете выставить счёт по любой брони на странице её деталей (вкладка «Финансы 30/50/20»).",
                "You can issue an invoice for any booking from its detail page (Finance 30/50/20 tab).",
              )}
              action={<Link to="/bookings" className={buttonPrimary}>{tr("Bronlarga o‘tish", "К броням", "Go to bookings")}</Link>}
            />
          ) : (
            <Card className="overflow-hidden p-0">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="border-b border-line bg-page text-[11px] font-bold uppercase tracking-wider text-ink2">
                    <tr>
                      <th className="px-5 py-3.5">{tr("Invoys / Bron", "Счёт / Бронь", "Invoice / Booking")}</th>
                      <th className="px-4 py-3.5">{tr("Buyurtmachi", "Заказчик", "Client")}</th>
                      <th className="px-4 py-3.5">{tr("Jami (QQS bilan)", "Итого (с НДС)", "Total (incl. VAT)")}</th>
                      <th className="px-4 py-3.5">{tr("To‘langan / Qoldiq", "Оплачено / Остаток", "Paid / Balance")}</th>
                      <th className="px-4 py-3.5">{tr("Muddat", "Срок", "Due date")}</th>
                      <th className="px-4 py-3.5">{tr("Holat", "Статус", "Status")}</th>
                      <th className="px-5 py-3.5 text-right">{tr("Amal", "Действие", "Action")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {filtered.map((inv) => {
                      const pct = inv.total_amount > 0 ? (inv.paid_amount / inv.total_amount) * 100 : 0;
                      return (
                        <tr key={inv.id} className="transition hover:bg-page/70">
                          <td className="px-5 py-4">
                            <p className="font-mono text-xs font-bold text-ink">{inv.id}</p>
                            <Link to={`/bookings/${inv.booking_id}`} className="text-xs font-semibold text-brand hover:underline">
                              {tr("Bron", "Бронь", "Booking")} #{inv.booking_id}
                            </Link>
                          </td>
                          <td className="px-4 py-4">
                            <p className="font-semibold text-ink">{inv.org_name}</p>
                            <p className="tnum text-xs text-ink2">{tr("STIR", "ИНН", "INN")}: {inv.org_inn}</p>
                          </td>
                          <td className="px-4 py-4">
                            <p className="tnum font-bold text-ink">{formatUZS(inv.total_amount, lang)}</p>
                            <p className="tnum text-[11px] text-ink2">{tr("QQS", "НДС", "VAT")}: {formatUZS(inv.vat_amount, lang)}</p>
                          </td>
                          <td className="px-4 py-4">
                            <p className="tnum text-xs font-semibold text-ok">{formatUZS(inv.paid_amount, lang)}</p>
                            <p className="tnum text-xs text-ink2">{tr("Qoldiq", "Остаток", "Due")}: {formatUZS(inv.balance_due, lang)}</p>
                            <div className="mt-1.5 w-28">
                              <ProgressBar value={pct} tone={inv.status === "paid" ? "ok" : "copper"} />
                            </div>
                          </td>
                          <td className="tnum px-4 py-4 text-xs text-ink2">{inv.due_at.slice(0, 10)}</td>
                          <td className="px-4 py-4">
                            <InvoiceStatus status={inv.status} />
                          </td>
                          <td className="px-5 py-4 text-right">
                            <button type="button" onClick={() => void openInvoice(inv)} className={`${buttonSecondary} min-h-9 px-3 text-xs`}>
                              {tr("30/50/20 & To‘lovlar", "30/50/20 и платежи", "30/50/20 & Payments")}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      ) : (
        <Card className="overflow-hidden p-0">
          {payouts.length === 0 ? (
            <div className="p-8 text-center text-sm text-ink2">
              {tr("Hozircha hamkor payout yozuvlari shakllanmagan.", "Выплаты партнёрам пока не сформированы.", "No partner payout records yet.")}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-line bg-page text-[11px] font-bold uppercase tracking-wider text-ink2">
                  <tr>
                    <th className="px-5 py-3.5">{tr("Hamkor", "Партнёр", "Partner")}</th>
                    <th className="px-4 py-3.5">{tr("Bron", "Бронь", "Booking")}</th>
                    <th className="px-4 py-3.5">{tr("Yalpi summa", "Брутто", "Gross")}</th>
                    <th className="px-4 py-3.5">{tr("Komissiya", "Комиссия", "Commission")}</th>
                    <th className="px-4 py-3.5">{tr("Sof payout", "К выплате", "Net payout")}</th>
                    <th className="px-4 py-3.5">{tr("Holat", "Статус", "Status")}</th>
                    <th className="px-5 py-3.5 text-right">{tr("Amal", "Действие", "Action")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {payouts.map((po) => {
                    const [lbl, tone] = payoutStatusInfo(po.status, lang);
                    return (
                      <tr key={po.id} className="hover:bg-page/70">
                        <td className="px-5 py-4">
                          <p className="font-semibold text-ink">{po.vendor_name}</p>
                          <p className="text-xs text-ink2">{getVendorLabel(po.vendor_type, lang)}</p>
                        </td>
                        <td className="px-4 py-4">
                          <Link to={`/bookings/${po.booking_id}`} className="font-mono text-xs font-semibold text-brand hover:underline">
                            {po.booking_id}
                          </Link>
                        </td>
                        <td className="tnum px-4 py-4 text-ink2">{formatUZS(po.gross_amount, lang)}</td>
                        <td className="tnum px-4 py-4 text-ink2">
                          {Math.round(po.commission_rate * 100)}% ({formatUZS(po.commission_amount, lang)})
                        </td>
                        <td className="tnum px-4 py-4 font-bold text-ink">{formatUZS(po.net_amount, lang)}</td>
                        <td className="px-4 py-4">
                          <Badge tone={tone}>{lbl}</Badge>
                          {po.payment_ref && <p className="mt-1 font-mono text-[11px] text-ink2">{po.payment_ref}</p>}
                        </td>
                        <td className="px-5 py-4 text-right">
                          {po.status !== "paid" ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSettleTarget(po);
                                setSettleRef(`PO-${po.id}-${Date.now().toString().slice(-4)}`);
                                setSettleErr(null);
                              }}
                              className={`${buttonPrimary} min-h-9 px-3 text-xs`}
                            >
                              {tr("To‘landi deb belgilash", "Отметить выплаченным", "Mark as paid")}
                            </button>
                          ) : (
                            <span className="text-xs text-ink2">{po.paid_at?.slice(0, 10) ?? tr("Yakunlangan", "Завершено", "Completed")}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Invoys 30/50/20 & To'lov Modali */}
      <Modal
        open={Boolean(selectedInv)}
        onClose={() => setSelectedInv(null)}
        title={selectedInv ? `${tr("Hisob-faktura", "Счёт-фактура", "Invoice")} ${selectedInv.id}` : tr("Hisob-faktura", "Счёт-фактура", "Invoice")}
        subtitle={selectedInv ? `${selectedInv.org_name} · ${tr("STIR", "ИНН", "INN")} ${selectedInv.org_inn}` : undefined}
        maxWidth="max-w-3xl"
      >
        {selectedInv && (
          <div className="space-y-5">
            <div className="grid gap-3 rounded-2xl border border-line bg-page p-4 sm:grid-cols-4">
              <div>
                <p className="text-[11px] font-semibold uppercase text-ink2">{tr("Jami summa", "Общая сумма", "Total amount")}</p>
                <p className="tnum mt-1 text-base font-bold text-ink">{formatUZS(selectedInv.total_amount, lang)}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-ink2">{tr("To‘langan", "Оплачено", "Paid")}</p>
                <p className="tnum mt-1 text-base font-bold text-ok">{formatUZS(selectedInv.paid_amount, lang)}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-ink2">{tr("Qoldiq", "Остаток", "Balance due")}</p>
                <p className="tnum mt-1 text-base font-bold text-brand">{formatUZS(selectedInv.balance_due, lang)}</p>
              </div>
              <div className="flex flex-col items-start justify-between gap-2 sm:items-end">
                <InvoiceStatus status={selectedInv.status} />
                <a
                  href={contractHtmlUrl(selectedInv.booking_id)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
                >
                  {tr("Shartnoma (HTML)", "Договор (HTML)", "Contract (HTML)")} <IconExternal className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            <div>
              <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-ink2">
                {tr("30 / 50 / 20 to‘lov bosqichlari", "Этапы оплаты 30 / 50 / 20", "30 / 50 / 20 payment milestones")}
              </h3>
              {msLoading ? (
                <Skeleton className="h-24" />
              ) : milestones.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line p-4 text-xs text-ink2">
                  {tr("Bosqichlar jadvali mavjud emas.", "График этапов отсутствует.", "No milestone schedule available.")}
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-3">
                  {milestones.map((ms) => (
                    <div key={ms.id} className="rounded-xl border border-line bg-card p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-brand">{ms.percent}%</span>
                        <MilestoneStatus status={ms.status} />
                      </div>
                      <p className="mt-1.5 text-sm font-semibold text-ink">{ms.label}</p>
                      <p className="tnum mt-1 text-sm font-bold text-ink">{formatUZS(ms.amount, lang)}</p>
                      <p className="mt-1 text-[11px] text-ink2">{tr("Muddat", "Срок", "Due")}: {ms.due_at.slice(0, 10)}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink2">
                {tr("Qayd etilgan tranzaksiyalar", "Зарегистрированные транзакции", "Recorded transactions")} ({selectedInv.payments.length})
              </h3>
              {selectedInv.payments.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line p-3.5 text-xs text-ink2">
                  {tr("Hozircha to‘lov tranzaksiyasi kiritilmagan.", "Платёжных транзакций пока нет.", "No payment transactions recorded yet.")}
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedInv.payments.map((pm) => (
                    <div key={pm.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-page px-3.5 py-2.5 text-xs">
                      <div>
                        <span className="font-bold text-ink">{providerLabel(pm.provider, lang)}</span>
                        <span className="ml-2 font-mono text-ink2">{pm.external_ref}</span>
                        {pm.note && <p className="mt-0.5 text-ink2">{pm.note}</p>}
                      </div>
                      <div className="text-right">
                        <p className="tnum font-bold text-ok">{formatUZS(pm.amount, lang)}</p>
                        <p className="text-[11px] text-ink2">{pm.created_at.slice(0, 10)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {isAdmin && selectedInv.balance_due > 0 && (
              <form onSubmit={handleRecordPayment} className="space-y-3 rounded-2xl border border-line bg-peach/35 p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-brand">
                  {tr("Admin: Kiruvchi to‘lovni qayd etish", "Админ: Зафиксировать входящий платёж", "Admin: Record incoming payment")}
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label={tr("To‘lov usuli", "Способ оплаты", "Payment method")} htmlFor="fin-prov">
                    <select
                      id="fin-prov"
                      className={fieldClass}
                      value={payProvider}
                      onChange={(e) => setPayProvider(e.target.value as "bank_transfer" | "payme" | "click" | "uzum")}
                    >
                      <option value="bank_transfer">{tr("Bank o‘tkazmasi", "Банковский перевод", "Bank transfer")}</option>
                      <option value="payme">Payme</option>
                      <option value="click">Click</option>
                      <option value="uzum">Uzum</option>
                    </select>
                  </Field>
                  <Field label={tr("Tranzaksiya / Platyejka №", "№ транзакции / платёжки", "Transaction / Ref #")} htmlFor="fin-ref">
                    <input id="fin-ref" className={fieldClass} value={payRef} onChange={(e) => setPayRef(e.target.value)} />
                  </Field>
                  <Field label={tr("Summa (so‘m)", "Сумма (сум)", "Amount (UZS)")} htmlFor="fin-amt">
                    <input
                      id="fin-amt"
                      type="number"
                      min={1}
                      className={`${fieldClass} tnum`}
                      value={payAmount}
                      onChange={(e) => setPayAmount(Number(e.target.value) || 0)}
                    />
                  </Field>
                </div>
                <Field label={tr("Izoh (ixtiyoriy)", "Комментарий (необязательно)", "Note (optional)")} htmlFor="fin-note">
                  <input id="fin-note" className={fieldClass} placeholder={tr("Masalan: 1-bosqich avans (30%)", "Например: 1-й этап аванс (30%)", "e.g. Milestone 1 advance (30%)")} value={payNote} onChange={(e) => setPayNote(e.target.value)} />
                </Field>
                {payErr && <p role="alert" className="text-xs font-semibold text-bad">{payErr}</p>}
                <div className="flex justify-end">
                  <button type="submit" disabled={payBusy} className={buttonPrimary}>
                    {payBusy ? tr("Saqlanmoqda…", "Сохранение…", "Saving…") : tr("To‘lovni tasdiqlash", "Подтвердить платёж", "Confirm payment")}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>

      {/* Admin payout tasdiqlash modali */}
      <Modal
        open={Boolean(settleTarget)}
        onClose={() => setSettleTarget(null)}
        title={tr("Hamkor payoutini to‘landi deb belgilash", "Отметить выплату партнёру", "Mark partner payout as paid")}
        subtitle={settleTarget ? `${settleTarget.vendor_name} · ${formatUZS(settleTarget.net_amount, lang)}` : undefined}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSettlePayout} className="space-y-4">
          <Field label={tr("Bank platyejka / o‘tkazma raqami", "Номер платёжного поручения", "Bank transfer reference #")} htmlFor="po-ref">
            <input id="po-ref" className={fieldClass} value={settleRef} onChange={(e) => setSettleRef(e.target.value)} />
          </Field>
          {settleErr && <p role="alert" className="text-xs font-semibold text-bad">{settleErr}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSettleTarget(null)} className={buttonSecondary}>{tr("Bekor qilish", "Отмена", "Cancel")}</button>
            <button type="submit" disabled={settleBusy} className={buttonPrimary}>
              {settleBusy ? tr("Saqlanmoqda…", "Сохранение…", "Saving…") : tr("Tasdiqlash", "Подтвердить", "Confirm")}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
