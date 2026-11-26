import type { ReactNode } from "react";

export function Skeleton() {
  return (
    <ul aria-busy="true" aria-label="Yuklanmoqda" className="space-y-3">
      {[0, 1, 2].map((i) => (
        <li key={i} className="h-36 animate-pulse rounded-2xl bg-card ring-1 ring-line" />
      ))}
    </ul>
  );
}

export function Notice({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <section role="status" className="rounded-2xl bg-card p-6 text-center ring-1 ring-line">
      <h2 className="text-base font-semibold">{title}</h2>
      {children && <p className="mt-2 text-sm leading-relaxed text-hint">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </section>
  );
}

export function Toast({ message }: { message: string | null }) {
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-10 flex justify-center px-4">
      {message && <p className="max-w-md rounded-xl bg-[#2D140E] px-4 py-3 text-sm text-white shadow-lg">{message}</p>}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: {
  value: T; onChange: (v: T) => void; items: { id: T; label: string; count?: number }[];
}) {
  return (
    <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl bg-line p-1">
      {items.map((t) => (
        <button
          key={t.id}
          role="tab"
          type="button"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={`min-h-11 rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand ${value === t.id ? "bg-card shadow-sm" : "text-hint"}`}
        >
          {t.label}
          {t.count ? <span className="ml-1.5 rounded-full bg-brand px-1.5 py-0.5 text-xs text-white tnum">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
