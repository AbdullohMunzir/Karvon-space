import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ApiError, contractHtmlUrl } from "../api/client";
import { getBookingContract, listDocuments } from "../api/endpoints";
import type { DocumentItem } from "../api/types";
import { IconCheck, IconCopy, IconDocument, IconExternal, IconRefresh, IconSearch, IconShield } from "../components/Icons";
import { BookingStatus } from "../components/StatusBadge";
import {
  Badge,
  Card,
  EmptyState,
  ErrorBox,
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
import { useI18n } from "../state/i18n";

export default function DocumentsPage() {
  const { user } = useAuth();
  const { lang, tr } = useI18n();
  const isPartner = user?.role === "partner";

  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<ApiError | null>(null);
  const [q, setQ] = useState("");
  const [onlyReady, setOnlyReady] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Shartnoma JSON ko'rish modali
  const [previewDoc, setPreviewDoc] = useState<DocumentItem | null>(null);
  const [contractJson, setContractJson] = useState<Record<string, unknown> | null>(null);
  const [contractBusy, setContractBusy] = useState(false);

  const loadDocs = useCallback(async (signal?: AbortSignal) => {
    if (isPartner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErr(null);
    try {
      const items = await listDocuments(signal);
      setDocs(items);
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setErr(
          e instanceof ApiError
            ? e
            : new ApiError(0, "ERROR", tr("Hujjatlarni yuklab bo‘lmadi.", "Не удалось загрузить документы.", "Failed to load documents.")),
        );
      }
    } finally {
      setLoading(false);
    }
  }, [isPartner, tr]);

  useEffect(() => {
    const ctl = new AbortController();
    void loadDocs(ctl.signal);
    return () => ctl.abort();
  }, [loadDocs]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return docs.filter((d) => {
      if (onlyReady && !d.ready_for_eimzo) return false;
      if (!query) return true;
      return (
        d.contract_no.toLowerCase().includes(query) ||
        d.event_title.toLowerCase().includes(query) ||
        d.venue_name.toLowerCase().includes(query) ||
        d.org_name.toLowerCase().includes(query) ||
        d.org_inn.includes(query) ||
        d.booking_id.toLowerCase().includes(query)
      );
    });
  }, [docs, q, onlyReady]);

  const stats = useMemo(() => {
    const readyCount = docs.filter((d) => d.ready_for_eimzo).length;
    const totalSum = docs.reduce((s, d) => s + d.total_price, 0);
    return { readyCount, totalSum };
  }, [docs]);

  const openPreview = async (doc: DocumentItem) => {
    setPreviewDoc(doc);
    setContractJson(null);
    setContractBusy(true);
    try {
      const data = await getBookingContract(doc.booking_id);
      setContractJson(data);
    } catch {
      setContractJson(null);
    } finally {
      setContractBusy(false);
    }
  };

  const copyHash = async (doc: DocumentItem) => {
    try {
      await navigator.clipboard.writeText(doc.contract_hash);
      setCopiedId(doc.booking_id);
      setTimeout(() => setCopiedId((p) => (p === doc.booking_id ? null : p)), 1800);
    } catch {
      /* clipboard ruxsati yo'q */
    }
  };

  if (isPartner) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow={tr("HUJJATLAR · DIDOX EHF", "ДОКУМЕНТЫ · ЭСФ DIDOX", "DOCUMENTS · DIDOX E-DOC")} title={tr("Shartnomalar va Didox Arxivi", "Архив договоров и ЭСФ Didox", "Contracts & Didox Archive")} />
        <EmptyState
          icon={<IconDocument />}
          title={tr("Tashkilotchi hujjatlari himoyalangan", "Документы организаторов защищены", "Organizer documents protected")}
          description={tr(
            "Buyurtmachining shartnoma va STIR ma’lumotlari hamkor kabinetiga ochilmaydi.",
            "Договоры и ИНН заказчиков недоступны в кабинете партнёра.",
            "Client contracts and Tax IDs are hidden from partner portals.",
          )}
          action={<Link to="/partner" className={buttonPrimary}>{tr("Hamkor portaliga qaytish", "Вернуться в портал партнёра", "Return to Partner Portal")}</Link>}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={tr("HUJJATLAR · DIDOX EHF", "ДОКУМЕНТЫ · ЭСФ DIDOX", "DOCUMENTS · DIDOX E-DOC")}
        title={tr("Shartnomalar va Didox Arxivi", "Архив договоров и ЭСФ Didox", "Contracts & Didox Archive")}
        subtitle={tr(
          "Barcha tasdiqlangan B2B shartnomalar, SHA-256 nazorat xeshi va A4 formatda chop etiladigan HTML hujjatlar.",
          "Все утверждённые B2B-договоры, контрольный хэш SHA-256 и HTML-документы для печати А4.",
          "All approved B2B contracts, SHA-256 verification hashes, and A4 printable HTML documents.",
        )}
        actions={
          <button type="button" onClick={() => void loadDocs()} className={buttonSecondary}>
            <IconRefresh /> {tr("Yangilash", "Обновить", "Refresh")}
          </button>
        }
      />

      {err && <ErrorBox error={err} onRetry={() => void loadDocs()} />}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatSparkCard
          icon={<IconDocument />}
          label={tr("Jami shartnomalar", "Всего договоров", "Total contracts")}
          value={String(docs.length)}
          hint={tr("Barcha bronlar bo‘yicha", "По всем броням", "Across all bookings")}
          tone="peach"
        />
        <StatSparkCard
          icon={<IconShield />}
          label={tr("E-IMZO / Didox tayyor", "Готово к E-IMZO / Didox", "E-IMZO / Didox ready")}
          value={String(stats.readyCount)}
          hint={tr("Tasdiqlangan imzo paketlari", "Подтверждённые пакеты", "Verified signature packs")}
          tone="ok"
        />
        <StatSparkCard
          icon={<IconCheck />}
          label={tr("Shartnomalar umumiy hajmi", "Общий объём договоров", "Total contract volume")}
          value={formatUZS(stats.totalSum, lang)}
          hint={tr("12% QQS bilan", "С НДС 12%", "Incl. 12% VAT")}
          tone="gold"
        />
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px] flex-1">
            <IconSearch className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink2" />
            <input
              type="search"
              className={`${fieldClass} pl-10`}
              placeholder={tr("Shartnoma №, tadbir nomi, STIR yoki kompaniya bo‘yicha qidirish…", "Поиск по № договора, мероприятию, ИНН или компании…", "Search by contract #, event, Tax ID, or company…")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line bg-page px-3.5 text-xs font-semibold text-ink">
            <input
              type="checkbox"
              checked={onlyReady}
              onChange={(e) => setOnlyReady(e.target.checked)}
              className="h-4 w-4 accent-brand"
            />
            {tr("Faqat E-IMZO tayyor hujjatlar", "Только готовые к E-IMZO", "E-IMZO ready only")}
          </label>
        </div>
      </Card>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<IconDocument />}
          title={tr("Hujjatlar topilmadi", "Документы не найдены", "No documents found")}
          description={tr(
            "Yangi bron yaratilganda tizim avtomatik ravishda shartnoma raqami va SHA-256 xeshini shakllantiradi.",
            "При создании новой брони система автоматически формирует номер договора и хэш SHA-256.",
            "When a new booking is created, the system automatically generates a contract number and SHA-256 hash.",
          )}
          action={<Link to="/proposals" className={buttonPrimary}>{tr("CFO Taklifga o‘tish", "К предложениям CFO", "Go to CFO Proposals")}</Link>}
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-line bg-page text-[11px] font-bold uppercase tracking-wider text-ink2">
                <tr>
                  <th className="px-5 py-3.5">{tr("Shartnoma № / SHA-256", "№ договора / SHA-256", "Contract # / SHA-256")}</th>
                  <th className="px-4 py-3.5">{tr("Tadbir va Maydon", "Мероприятие и площадка", "Event & Venue")}</th>
                  <th className="px-4 py-3.5">{tr("Kontragent (STIR)", "Контрагент (ИНН)", "Counterparty (Tax ID)")}</th>
                  <th className="px-4 py-3.5">{tr("Summa", "Сумма", "Amount")}</th>
                  <th className="px-4 py-3.5">{tr("Didox / Holat", "Didox / Статус", "Didox / Status")}</th>
                  <th className="px-5 py-3.5 text-right">{tr("Hujjat", "Документ", "Document")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((doc) => (
                  <tr key={doc.booking_id} className="transition hover:bg-page/70">
                    <td className="px-5 py-4">
                      <p className="font-mono text-xs font-bold text-ink">{doc.contract_no}</p>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="font-mono text-[11px] text-ink2">{doc.contract_hash.slice(0, 12)}…</span>
                        <button
                          type="button"
                          onClick={() => void copyHash(doc)}
                          className="text-[11px] font-semibold text-brand hover:underline"
                          title={tr("SHA-256 xeshni nusxalash", "Копировать хэш SHA-256", "Copy SHA-256 hash")}
                        >
                          {copiedId === doc.booking_id ? <IconCheck className="h-3.5 w-3.5 text-ok" /> : <IconCopy className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <Link to={`/bookings/${doc.booking_id}`} className="font-semibold text-ink hover:text-brand">
                        {doc.event_title}
                      </Link>
                      <p className="text-xs text-ink2">
                        {doc.venue_name} · {doc.date_start} ({doc.duration_days}{" "}
                        {tr("kun", doc.duration_days === 1 ? "день" : "дня", doc.duration_days === 1 ? "day" : "days")})
                      </p>
                    </td>
                    <td className="px-4 py-4">
                      <p className="font-semibold text-ink">{doc.org_name}</p>
                      <p className="tnum text-xs text-ink2">{tr("STIR", "ИНН", "INN")}: {doc.org_inn}</p>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <p className="tnum font-bold text-ink">{formatUZS(doc.total_price, lang)}</p>
                      <p className="tnum text-[11px] text-ink2">{tr("QQS", "НДС", "VAT")}: {formatUZS(doc.vat_amount, lang)}</p>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <BookingStatus status={doc.booking_status} />
                        {doc.ready_for_eimzo ? (
                          <Badge tone="ok">{tr("E-IMZO tayyor", "Готов к E-IMZO", "E-IMZO ready")}</Badge>
                        ) : (
                          <Badge tone="sand">{tr("Tasdiq kutilmoqda", "Ожидает подтверждения", "Pending approval")}</Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button type="button" onClick={() => void openPreview(doc)} className={`${buttonSecondary} min-h-9 px-3 text-xs`}>
                          {tr("Rekvizitlar", "Реквизиты", "Details")}
                        </button>
                        <a
                          href={contractHtmlUrl(doc.booking_id)}
                          target="_blank"
                          rel="noreferrer"
                          className={`${buttonPrimary} min-h-9 px-3 text-xs`}
                        >
                          {tr("HTML / Chop etish", "HTML / Печать", "HTML / Print")} <IconExternal className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={previewDoc ? `${tr("Shartnoma", "Договор", "Contract")} ${previewDoc.contract_no}` : tr("Shartnoma", "Договор", "Contract")}
        subtitle={previewDoc ? `${previewDoc.org_name} · ${tr("STIR", "ИНН", "INN")} ${previewDoc.org_inn}` : undefined}
      >
        {previewDoc && (
          <div className="space-y-4">
            <div className="grid gap-3 rounded-2xl border border-line bg-page p-4 sm:grid-cols-2">
              <div>
                <p className="text-[11px] font-semibold uppercase text-ink2">{tr("Tadbir & Maydon", "Мероприятие и площадка", "Event & Venue")}</p>
                <p className="mt-1 font-bold text-ink">{previewDoc.event_title}</p>
                <p className="text-xs text-ink2">{previewDoc.venue_name} · {previewDoc.date_start}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-ink2">{tr("SHA-256 Nazorat Xeshi", "Контрольный хэш SHA-256", "SHA-256 Checksum")}</p>
                <p className="mt-1 break-all font-mono text-xs text-ink">{previewDoc.contract_hash}</p>
              </div>
            </div>

            {contractBusy ? (
              <Skeleton className="h-32" />
            ) : contractJson ? (
              <div className="rounded-2xl border border-line bg-page p-4">
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-ink2">
                  {tr("Didox EHF ma’lumotlar paketi", "Пакет данных ЭСФ Didox", "Didox E-Invoice Payload")}
                </p>
                <dl className="grid gap-2 text-xs sm:grid-cols-2">
                  {Object.entries(contractJson)
                    .filter(([, v]) => typeof v !== "object" || v === null)
                    .slice(0, 12)
                    .map(([k, v]) => (
                      <div key={k} className="rounded-xl bg-card px-3 py-2">
                        <dt className="text-[10px] font-bold uppercase text-ink2">{k}</dt>
                        <dd className="tnum mt-0.5 break-all font-semibold text-ink">{String(v ?? "—")}</dd>
                      </div>
                    ))}
                </dl>
              </div>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              <Link to={`/bookings/${previewDoc.booking_id}`} className={buttonSecondary}>
                {tr("Bronga o‘tish", "К брони", "Go to booking")}
              </Link>
              <a
                href={contractHtmlUrl(previewDoc.booking_id)}
                target="_blank"
                rel="noreferrer"
                className={buttonPrimary}
              >
                {tr("Chop etiladigan A4 HTML", "Печатный А4 HTML", "Printable A4 HTML")} <IconExternal />
              </a>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
