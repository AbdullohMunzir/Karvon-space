import { formatUZS } from "../format";
import type { Decision, PartnerDispatch } from "../types";
import { StatusBadge } from "./StatusBadge";

const VENDOR_LABEL: Record<string, string> = {
  venue: "Zal",
  hotel: "Mehmonxona",
  catering_transfer: "Transfer va keytering",
  expo_av: "Ekspo va AV",
};

interface Props {
  d: PartnerDispatch;
  busy: boolean;
  highlighted: boolean;
  onDecide: (d: PartnerDispatch, decision: Decision) => void;
}

export function DispatchCard({ d, busy, highlighted, onDecide }: Props) {
  return (
    <li
      id={`d-${d.id}`}
      className={`rounded-2xl bg-card p-4 shadow-sm ring-1 transition-shadow ${highlighted ? "ring-2 ring-brand" : "ring-line"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-xs text-hint tnum">#{d.booking_id}</p>
          <h3 className="mt-0.5 break-words text-base font-semibold leading-snug">{d.vendor_name}</h3>
        </div>
        <StatusBadge status={d.status} />
      </div>

      <p className="mt-2 text-sm text-hint">
        {VENDOR_LABEL[d.vendor_type] ?? d.vendor_type} · {d.venue_name}
        {d.is_backup && <span className="ml-1 font-semibold text-brand">· Zaxira so‘rov</span>}
      </p>
      <p className="mt-2 text-sm leading-relaxed">{d.payload_summary}</p>
      <p className="mt-3 text-lg font-bold tnum">{formatUZS(d.amount)}</p>

      {d.status === "pending" && (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecide(d, "approved")}
            className="min-h-11 rounded-xl bg-brand px-3 text-sm font-semibold text-white active:bg-brand-dark disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {busy ? "Yuborilmoqda…" : "Tasdiqlash"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecide(d, "rejected")}
            className="min-h-11 rounded-xl bg-transparent px-3 text-sm font-semibold text-ink ring-1 ring-line active:bg-line disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Band (Rad etish)
          </button>
        </div>
      )}
    </li>
  );
}
