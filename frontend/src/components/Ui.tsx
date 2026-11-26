import { useEffect, type ReactNode } from "react";
import { ApiError } from "../api/client";
import { useI18n } from "../state/i18n";
import { IconClose, IconWarn } from "./Icons";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section className={`card-elevated rounded-2xl border border-line bg-card p-5 ${className}`}>
      {children}
    </section>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-2xl bg-sand ${className}`} />;
}

export type BadgeTone = "sand" | "ok" | "gold" | "bad" | "info" | "brand";

export function Badge({ tone = "sand", children, className = "" }: { tone?: BadgeTone; children: ReactNode; className?: string }) {
  const t: Record<BadgeTone, string> = {
    sand: "bg-sand text-ink2",
    ok: "bg-ok-bg text-ok",
    gold: "bg-gold-bg text-gold",
    bad: "bg-bad-bg text-bad",
    info: "bg-info-bg text-info",
    brand: "bg-peach text-brand",
  };
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${t[tone]} ${className}`}>
      {children}
    </span>
  );
}

export function ErrorBox({ error, onRetry }: { error: ApiError; onRetry?: () => void }) {
  const { tr } = useI18n();
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-bad/25 bg-bad-bg p-4 text-bad">
      <IconWarn className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{error.message}</p>
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="min-h-11 shrink-0 rounded-xl bg-bad px-4 text-sm font-semibold text-white hover:opacity-90">
          {tr("Qayta urinish", "Повторить", "Retry")}
        </button>
      )}
    </div>
  );
}

export const buttonPrimary =
  "inline-flex min-h-11 shrink-0 whitespace-nowrap items-center justify-center gap-2 rounded-xl bg-brand px-5 text-sm font-semibold text-white transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50";
export const buttonSecondary =
  "inline-flex min-h-11 shrink-0 whitespace-nowrap items-center justify-center gap-2 rounded-xl border border-line bg-card px-4 text-sm font-semibold text-ink transition hover:bg-sand disabled:cursor-not-allowed disabled:opacity-50";
export const buttonEspresso =
  "inline-flex min-h-11 shrink-0 whitespace-nowrap items-center justify-center gap-2 rounded-xl bg-espresso px-5 text-sm font-semibold text-white transition hover:bg-espresso-soft disabled:cursor-not-allowed disabled:opacity-50";
export const fieldClass =
  "min-h-11 w-full rounded-xl border border-line bg-page px-3.5 text-sm text-ink placeholder:text-ink2/70 focus:border-brand focus:bg-card";

export function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <label htmlFor={htmlFor} className="block text-[11px] font-semibold uppercase tracking-wide text-ink2">
          {label}
        </label>
        {hint && <span className="text-[11px] text-ink2">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

export function IconTile({
  children,
  tone = "peach",
  className = "",
}: {
  children: ReactNode;
  tone?: "peach" | "ok" | "gold" | "bad" | "info" | "sand";
  className?: string;
}) {
  const styles = {
    peach: "bg-peach text-brand",
    ok: "bg-ok-bg text-ok",
    gold: "bg-gold-bg text-gold",
    bad: "bg-bad-bg text-bad",
    info: "bg-info-bg text-info",
    sand: "bg-sand text-ink",
  }[tone];
  return <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${styles} ${className}`}>{children}</span>;
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="text-[11px] font-semibold uppercase tracking-widest text-brand">{eyebrow}</p>}
        <h1 className="mt-1 text-2xl font-bold text-ink sm:text-[26px]">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-ink2">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </header>
  );
}

export function ProgressBar({ value, tone = "copper" }: { value: number; tone?: "copper" | "ok" | "gold" | "bad" }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const fill = { copper: "bg-copper", ok: "bg-ok", gold: "bg-gold", bad: "bg-bad" }[tone];
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-sand">
      <div className={`h-full rounded-full transition-all ${fill}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Tabs<T extends string>({
  items,
  active,
  onChange,
  label = "Bo‘limlar",
}: {
  items: { id: T; label: string; count?: number }[];
  active: T;
  onChange: (id: T) => void;
  label?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1.5 rounded-2xl border border-line bg-sand/70 p-1.5">
      {items.map((it) => {
        const on = it.id === active;
        return (
          <button
            key={it.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(it.id)}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition ${
              on ? "bg-card text-ink shadow-sm" : "text-ink2 hover:text-ink"
            }`}
          >
            {it.label}
            {typeof it.count === "number" && (
              <span className={`tnum rounded-full px-2 py-0.5 text-[11px] font-bold ${on ? "bg-peach text-brand" : "bg-card/80 text-ink2"}`}>
                {it.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-card px-6 py-10 text-center">
      <IconTile tone="peach" className="h-12 w-12">{icon}</IconTile>
      <h3 className="mt-4 text-base font-bold text-ink">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-ink2">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidth = "max-w-2xl",
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}) {
  const { tr } = useI18n();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-espresso-deep/55 p-4 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`max-h-[90vh] w-full ${maxWidth} flex flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-2xl`}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-ink">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-ink2">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr("Yopish", "Закрыть", "Close")}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-ink2 hover:bg-sand hover:text-ink"
          >
            <IconClose />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function StatSparkCard({
  icon,
  label,
  value,
  hint,
  tone = "peach",
  sparkPath = "M2 22 C16 20, 26 12, 42 14 C56 16, 68 6, 86 4",
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint: string;
  tone?: "peach" | "gold" | "ok" | "sand";
  sparkPath?: string;
}) {
  const stroke = { peach: "#C97A42", gold: "#D97706", ok: "#15803D", sand: "#8C6F62" }[tone];
  const valSize = value.length > 14 ? "text-[18px]" : value.length > 6 ? "text-[20px]" : "text-[26px]";
  return (
    <div className="card-elevated relative overflow-hidden rounded-2xl border border-line bg-card px-4 py-3.5 transition hover:-translate-y-0.5 hover:border-copper/45">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-3">
          <IconTile tone={tone} className="mt-0.5 h-10 w-10 rounded-xl">{icon}</IconTile>
          <div className="min-w-0">
            <p className={`tnum font-bold leading-tight tracking-tight text-ink ${valSize}`}>{value}</p>
            <p className="mt-0.5 truncate text-xs font-medium text-ink2">{label}</p>
          </div>
        </div>
        <svg viewBox="0 0 88 26" className="mt-1 h-7 w-11 shrink-0 opacity-85 xl:w-14" fill="none" aria-hidden="true">
          <path d={sparkPath} stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </div>
      <p className="mt-2.5 truncate border-t border-line/60 pt-2 text-[11.5px] font-medium text-ink2">{hint}</p>
    </div>
  );
}
