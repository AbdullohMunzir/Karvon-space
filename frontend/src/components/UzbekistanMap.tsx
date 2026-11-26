import { useState, type KeyboardEvent } from "react";
import type { Region, VenueListItem } from "../api/types";
import { formatInt } from "../lib/format";
import { useI18n } from "../state/i18n";

interface Props {
  regions: Region[];
  viewBox: string;
  venues: VenueListItem[];
  selectedId: string | null;
  onSelect: (venueId: string) => void;
  onOpen: (venueId: string) => void;
}

const FILL = { none: "#efe9dd", has: "#f6dccd", selected: "#eeb09a" };
const VALLEY_VIEW = "430 155 315 182";

export function UzbekistanMap({ regions, viewBox, venues, selectedId, onSelect, onOpen }: Props) {
  const { tr } = useI18n();
  const [zoom, setZoom] = useState<"uz" | "valley">("uz");
  const vb = zoom === "valley" ? VALLEY_VIEW : viewBox;
  const font = zoom === "valley" ? 8 : 12, pinR = zoom === "valley" ? 3.5 : 5, pill = zoom === "valley" ? 0.6 : 1;
  const byRegion = new Map<string, VenueListItem[]>();
  venues.forEach((v) => byRegion.set(v.region_key, [...(byRegion.get(v.region_key) ?? []), v]));
  const selected = venues.find((v) => v.id === selectedId) ?? null;

  const choose = (key: string) => {
    const list = byRegion.get(key);
    if (!list?.length) return;
    const i = list.findIndex((v) => v.id === selectedId);
    onSelect(list[(i + 1) % list.length].id);
  };
  const keyHandler = (key: string) => (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(key); }
  };

  return (
    <div>
    <div role="group" aria-label={tr("Xarita ko‘rinishi", "Вид карты", "Map view")} className="mb-2 inline-flex rounded-xl bg-sand p-1">
      {([["uz", tr("O‘zbekiston", "Узбекистан", "Uzbekistan")], ["valley", tr("Toshkent & Vodiy", "Ташкент и Долина", "Tashkent & Valley")]] as const).map(([k, label]) => (
        <button key={k} type="button" aria-pressed={zoom === k} onClick={() => setZoom(k)}
          className={`min-h-11 rounded-lg px-3 text-sm font-semibold ${zoom === k ? "bg-card shadow-sm" : "text-ink2"}`}>{label}</button>
      ))}
    </div>
    <svg viewBox={vb} role="group" aria-label={tr("O‘zbekiston viloyatlari xaritasi", "Карта регионов Узбекистана", "Map of Uzbekistan regions")} className="h-auto w-full">
      {regions.map((r) => {
        const list = byRegion.get(r.key) ?? [];
        const isSel = !!selected && selected.region_key === r.key;
        const state = isSel ? "selected" : list.length ? "has" : "none";
        const interactive = list.length > 0;
        return (
          <path
            key={r.key}
            d={r.polygon_svg ?? ""}
            data-region={r.key}
            data-state={state}
            fill={FILL[state]}
            stroke="#fff"
            strokeWidth={1.2}
            role={interactive ? "button" : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-label={interactive ? `${r.name}: ${list.length} ${tr("ta maydon", "площ.", "venues")}` : undefined}
            aria-pressed={interactive ? isSel : undefined}
            style={{ cursor: interactive ? "pointer" : "default" }}
            onClick={interactive ? () => choose(r.key) : undefined}
            onDoubleClick={interactive ? () => onOpen((isSel ? selected! : list[0]).id) : undefined}
            onKeyDown={interactive ? keyHandler(r.key) : undefined}
          />
        );
      })}

      {regions.map((r) => {
        const list = byRegion.get(r.key) ?? [];
        if (!list.length || r.map_x == null || r.map_y == null) return null;
        const isSel = !!selected && selected.region_key === r.key;
        const { lx = 0, ly = 14 } = r.label;
        return (
          <g key={`pin-${r.key}`} pointerEvents="none">
            <circle cx={r.map_x} cy={r.map_y} r={isSel ? pinR + 1.5 : pinR} fill={isSel ? "#2d140e" : "#c64320"} stroke="#fff" strokeWidth={1.5} />
            <text x={r.map_x + lx} y={r.map_y + ly} textAnchor="middle" fontSize={font} fontWeight={600} fill="#2d140e" stroke="#fff" strokeWidth={font / 4} paintOrder="stroke">
              {r.name}{list.length > 1 ? ` (${list.length})` : ""}
            </text>
          </g>
        );
      })}

      {selected && (() => {
        const r = regions.find((x) => x.key === selected.region_key);
        if (!r || r.map_x == null || r.map_y == null) return null;
        const label = formatInt(selected.price_per_day);
        const x = r.map_x + (r.label.px ?? 0), y = r.map_y + (r.label.py ?? -30);
        return (
          <g pointerEvents="none" data-testid="map-price-pill">
            <rect x={x - 38 * pill} y={y - 9 * pill} width={76 * pill} height={18 * pill} rx={9 * pill} fill="#2d140e" />
            <text x={x} y={y + 3.5 * pill} textAnchor="middle" fontSize={10 * pill} fontWeight={600} fill="#fff">{label}</text>
          </g>
        );
      })()}
    </svg>
    </div>
  );
}
