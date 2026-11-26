import { useI18n, type Lang } from "../state/i18n";
import { Badge, type BadgeTone } from "./Ui";

type Labels = Record<Lang, string>;
type StatusMap = Record<string, [Labels, BadgeTone]>;

const BOOKING: StatusMap = {
  pending: [{ uz: "Hamkorlar javobi kutilmoqda", ru: "Ожидание ответа партнёров", en: "Awaiting partners" }, "gold"],
  partial: [{ uz: "Qisman tasdiqlandi", ru: "Частично подтверждено", en: "Partially confirmed" }, "gold"],
  approved: [{ uz: "Tasdiqlandi", ru: "Подтверждено", en: "Confirmed" }, "ok"],
  rejected: [{ uz: "Rad etildi", ru: "Отклонено", en: "Rejected" }, "bad"],
  cancelled: [{ uz: "Bekor qilindi", ru: "Отменено", en: "Cancelled" }, "sand"],
  expired: [{ uz: "Muddati tugadi", ru: "Срок истёк", en: "Expired" }, "sand"],
};

const DISPATCH: StatusMap = {
  pending: [{ uz: "Kutilmoqda", ru: "Ожидается", en: "Pending" }, "gold"],
  approved: [{ uz: "Tasdiqlandi", ru: "Подтверждено", en: "Approved" }, "ok"],
  rejected: [{ uz: "Rad etildi", ru: "Отклонено", en: "Rejected" }, "bad"],
  reassigned: [{ uz: "Zaxiraga o‘tdi", ru: "Передано в резерв", en: "Reassigned" }, "sand"],
};

const PROPOSAL: StatusMap = {
  draft: [{ uz: "Qoralama", ru: "Черновик", en: "Draft" }, "sand"],
  shared: [{ uz: "CFO ko‘rib chiqmoqda", ru: "На согласовании у CFO", en: "Under CFO review" }, "info"],
  approved: [{ uz: "CFO tasdiqladi", ru: "Одобрено CFO", en: "CFO approved" }, "ok"],
  changes_requested: [{ uz: "Tuzatish so‘raldi", ru: "Запрошены правки", en: "Changes requested" }, "gold"],
  converted: [{ uz: "Bronga aylantirildi", ru: "Переведено в бронь", en: "Converted to booking" }, "brand"],
};

const INVOICE: StatusMap = {
  issued: [{ uz: "Chiqarilgan", ru: "Выставлен", en: "Issued" }, "info"],
  partially_paid: [{ uz: "Qisman to‘langan", ru: "Частично оплачен", en: "Partially paid" }, "gold"],
  paid: [{ uz: "To‘liq to‘langan", ru: "Оплачен полностью", en: "Paid" }, "ok"],
  cancelled: [{ uz: "Bekor qilingan", ru: "Аннулирован", en: "Cancelled" }, "sand"],
};

const MILESTONE: StatusMap = {
  pending: [{ uz: "Kutilmoqda", ru: "Ожидается", en: "Pending" }, "gold"],
  paid: [{ uz: "To‘langan", ru: "Оплачено", en: "Paid" }, "ok"],
  overdue: [{ uz: "Kechikkan", ru: "Просрочено", en: "Overdue" }, "bad"],
};

const COUNTER_OFFER: StatusMap = {
  pending: [{ uz: "Qaror kutilmoqda", ru: "Ожидает решения", en: "Pending decision" }, "gold"],
  accepted: [{ uz: "Qabul qilindi", ru: "Принято", en: "Accepted" }, "ok"],
  declined: [{ uz: "Rad etildi", ru: "Отклонено", en: "Declined" }, "sand"],
};

const CHANGE_ORDER: StatusMap = {
  pending: [{ uz: "Ko‘rib chiqilmoqda", ru: "На рассмотрении", en: "Pending review" }, "gold"],
  approved: [{ uz: "Tasdiqlandi", ru: "Одобрено", en: "Approved" }, "ok"],
  rejected: [{ uz: "Rad etildi", ru: "Отклонено", en: "Rejected" }, "bad"],
};

function renderBadge(map: StatusMap, status: string, lang: Lang) {
  const entry = map[status];
  if (!entry) return <Badge tone="sand">{status}</Badge>;
  return <Badge tone={entry[1]}>{entry[0][lang]}</Badge>;
}

export const bookingStatusLabel = (s: string, lang: Lang = "uz") => BOOKING[s]?.[0]?.[lang] ?? s;

export function BookingStatus({ status }: { status: string }) {
  return renderBadge(BOOKING, status, useI18n().lang);
}

export function DispatchStatus({ status }: { status: string }) {
  return renderBadge(DISPATCH, status, useI18n().lang);
}

export function ProposalStatus({ status }: { status: string }) {
  return renderBadge(PROPOSAL, status, useI18n().lang);
}

export function InvoiceStatus({ status }: { status: string }) {
  return renderBadge(INVOICE, status, useI18n().lang);
}

export function MilestoneStatus({ status }: { status: string }) {
  return renderBadge(MILESTONE, status, useI18n().lang);
}

export function CounterOfferStatus({ status }: { status: string }) {
  return renderBadge(COUNTER_OFFER, status, useI18n().lang);
}

export function ChangeOrderStatus({ status }: { status: string }) {
  return renderBadge(CHANGE_ORDER, status, useI18n().lang);
}

export const VENDOR_LABEL: Record<string, string> = {
  venue: "Zal",
  hotel: "Mehmonxona",
  catering: "Keytering",
  transport: "Transport",
  catering_transfer: "Transfer va keytering",
  expo_av: "Ekspo va AV",
  volunteers: "Volontyorlar",
  polygraphy: "Poligrafiya",
};

const VENDOR_LABELS: Record<string, Labels> = {
  venue: { uz: "Zal", ru: "Зал", en: "Venue" },
  hotel: { uz: "Mehmonxona", ru: "Отель", en: "Hotel" },
  catering: { uz: "Keytering", ru: "Кейтеринг", en: "Catering" },
  transport: { uz: "Transport", ru: "Транспорт", en: "Transport" },
  catering_transfer: { uz: "Transfer va keytering", ru: "Трансфер и кейтеринг", en: "Transfer & Catering" },
  expo_av: { uz: "Ekspo va AV", ru: "Экспо и AV", en: "Expo & AV" },
  volunteers: { uz: "Volontyorlar", ru: "Волонтёры", en: "Volunteers" },
  polygraphy: { uz: "Poligrafiya", ru: "Полиграфия", en: "Polygraphy" },
};

export const getVendorLabel = (vendorType: string, lang: Lang = "uz") => VENDOR_LABELS[vendorType]?.[lang] ?? vendorType;
