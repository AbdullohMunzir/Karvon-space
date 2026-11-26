import { useEffect } from "react";
import { quoteExpo } from "../api/endpoints";
import type { ExpoQuote } from "../api/types";
import { useAsync } from "../hooks/useAsync";
import { useDebounced } from "../hooks/useDebounced";
import { formatInt, formatKw, formatUZS } from "../lib/format";
import { useI18n } from "../state/i18n";
import { IconMinus, IconPlus, IconWarn } from "./Icons";
import { Card, ErrorBox } from "./Ui";

interface Props {
  venueId: string; std: number; vip: number; setupDays: number;
  onChange: (p: { std?: number; vip?: number; setupDays?: number }) => void; onResult: (r: ExpoQuote | null) => void;
}

function Counter({
  label,
  hint,
  value,
  onChange,
  decLabel,
  incLabel,
}: {
  label: string;
  hint: string;
  value: number;
  onChange: (n: number) => void;
  decLabel: string;
  incLabel: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-sand p-3">
      <div><p className="text-sm font-semibold">{label}</p><p className="text-xs text-ink2">{hint}</p></div>
      <div className="flex items-center gap-2">
        <button type="button" aria-label={decLabel} disabled={value <= 0} onClick={() => onChange(value - 1)} className="grid h-11 w-11 place-items-center rounded-xl bg-card ring-1 ring-line disabled:opacity-40"><IconMinus /></button>
        <span className="tnum w-10 text-center text-base font-bold" aria-live="polite">{value}</span>
        <button type="button" aria-label={incLabel} disabled={value >= 2000} onClick={() => onChange(value + 1)} className="grid h-11 w-11 place-items-center rounded-xl bg-card ring-1 ring-line"><IconPlus /></button>
      </div>
    </div>
  );
}

function Bar({ label, text, percent }: { label: string; text: string; percent: number }) {
  const over = percent > 100;
  return (
    <div>
      <div className="flex justify-between text-xs"><span className="font-semibold">{label}</span><span className={`tnum ${over ? "font-bold text-bad" : "text-ink2"}`}>{text}</span></div>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(percent))} className="mt-1 h-2.5 overflow-hidden rounded-full bg-line">
        <div className={`h-full rounded-full ${over ? "bg-bad" : percent > 85 ? "bg-gold" : "bg-ok"}`} style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
    </div>
  );
}

export function ExpoConfigurator({ venueId, std, vip, setupDays, onChange, onResult }: Props) {
  const { lang, tr } = useI18n();
  const dStd = useDebounced(std, 250), dVip = useDebounced(vip, 250);
  const enabled = dStd + dVip > 0;
  const q = useAsync((s) => quoteExpo({ venue_id: venueId, std_booths_3x3: dStd, vip_booths_6x3: dVip, setup_days: setupDays }, s), [venueId, dStd, dVip, setupDays], enabled);
  const r = enabled ? q.data : undefined;
  useEffect(() => { onResult(enabled ? q.data ?? null : null); }, [q.data, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  const stdLabel = tr("3×3 m standart stend", "Стандартный стенд 3×3 м", "3×3 m standard booth");
  const vipLabel = tr("6×3 m VIP stend", "VIP-стенд 6×3 м", "6×3 m VIP booth");

  return (
    <Card>
      <h2 className="text-base font-bold">{tr("Ko‘rgazma stend konfiguratori", "Конфигуратор выставочных стендов", "Expo booth configurator")}</h2>
      <div className="mt-4 space-y-3">
        <Counter
          label={stdLabel}
          hint="9 m² · 1.2 kW"
          value={std}
          onChange={(n) => onChange({ std: n })}
          decLabel={`${stdLabel}: ${tr("kamaytirish", "уменьшить", "decrease")}`}
          incLabel={`${stdLabel}: ${tr("ko‘paytirish", "увеличить", "increase")}`}
        />
        <Counter
          label={vipLabel}
          hint="18 m² · 2.5 kW"
          value={vip}
          onChange={(n) => onChange({ vip: n })}
          decLabel={`${vipLabel}: ${tr("kamaytirish", "уменьшить", "decrease")}`}
          incLabel={`${vipLabel}: ${tr("ko‘paytirish", "увеличить", "increase")}`}
        />
        <fieldset>
          <legend className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink2">{tr("Montaj kunlari", "Дни монтажа", "Setup days")}</legend>
          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2].map((d) => (
              <button key={d} type="button" aria-pressed={setupDays === d} onClick={() => onChange({ setupDays: d })} className={`min-h-11 rounded-xl text-sm font-semibold ${setupDays === d ? "bg-ink text-white" : "bg-sand hover:bg-line"}`}>{d}</button>
            ))}
          </div>
        </fieldset>
      </div>

      {q.error && <div className="mt-4"><ErrorBox error={q.error} onRetry={q.reload} /></div>}
      {!enabled && <p className="mt-4 text-sm text-ink2">{tr("Stend sonini kiriting: maydon va elektr yuki hisoblanadi.", "Укажите число стендов: рассчитаем площадь и нагрузку (кВт).", "Enter booth counts to compute floor area and power load.")}</p>}
      {r && (
        <div className={`mt-4 space-y-3 ${q.loading ? "opacity-60" : ""}`} aria-live="polite">
          <Bar label={tr("Maydon bandligi", "Занятость площади", "Floor occupancy")} text={`${formatInt(r.used_sqm)} / ${formatInt(r.sqm_limit)} m²`} percent={r.sqm_percent} />
          <Bar label={tr("Elektr yuklamasi", "Электронагрузка", "Power load")} text={`${formatKw(r.used_kw)} / ${formatKw(r.kw_limit)}`} percent={r.kw_percent} />
          {!r.is_valid && r.message && <p role="alert" className="flex items-start gap-2 rounded-xl bg-bad-bg p-3 text-sm font-semibold text-bad"><IconWarn className="mt-0.5 shrink-0" />{r.message}</p>}
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between"><dt className="text-ink2">{tr("Stendlar", "Стенды", "Booths")}</dt><dd className="tnum">{formatUZS(r.booth_cost, lang)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink2">{tr(`Montaj (${r.setup_days} kun)`, `Монтаж (${r.setup_days} дн.)`, `Setup (${r.setup_days} d)`)}</dt><dd className="tnum">{formatUZS(r.setup_cost, lang)}</dd></div>
            <div className="flex justify-between border-t border-line pt-1 font-bold"><dt>{tr("Ekspo xizmatlari", "Итого Экспо", "Expo total")}</dt><dd className="tnum">{formatUZS(r.expo_cost, lang)}</dd></div>
          </dl>
        </div>
      )}
    </Card>
  );
}
