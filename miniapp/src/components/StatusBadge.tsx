import { STATUS_LABEL } from "../format";

// Har belgi o'z fonida: Telegram'ning och/to'q mavzusida ham o'qiladi (kontrast tekshirilgan juftliklar).
const STYLE: Record<string, string> = {
  pending: "bg-[#FEF5E7] text-[#8A5608]",
  approved: "bg-[#DCFCE7] text-[#14532D]",
  rejected: "bg-[#FEE2E2] text-[#991B1B]",
  reassigned: "bg-[#E0E7FF] text-[#3730A3]",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${STYLE[status] ?? "bg-[#F2ECE1] text-[#6B584C]"}`}>
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}
