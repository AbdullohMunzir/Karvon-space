import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { PolygraphyConfig } from "../api/types";
import type { Availability } from "../lib/calendar";
import { prefill, type BriefHints } from "../lib/brief";

/** Tashkilotchi tanlovlari (bron qoralamasi). Keyingi qadamlar (paket, bron) shu yerdan o'qiydi. Narx bu yerda HISOBLANMAYDI. */
export interface Draft {
  venueId: string | null;
  spaceId: string | null;
  startDay: number | null;
  startDate: string | null;
  duration: number;
  timeSlot: string | null;
  withHost: boolean;
  rooms: number;
  std: number;
  vip: number;
  setupDays: number;
  addonIds: string[];
  volunteersCount?: number;
  polygraphy?: PolygraphyConfig | null;
  brief: BriefHints | null; // AI Brief maslahatlari: maydon ochilganda tanlovlarga o'tadi
}

export const EMPTY: Draft = {
  venueId: null,
  spaceId: null,
  startDay: null,
  startDate: null,
  duration: 1,
  timeSlot: null,
  withHost: false,
  rooms: 0,
  std: 0,
  vip: 0,
  setupDays: 0,
  addonIds: [],
  volunteersCount: 0,
  polygraphy: null,
  brief: null,
};
const KEY = "karvon.draft.v1";

function load(): Draft {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? { ...EMPTY, ...JSON.parse(raw) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

interface Ctx {
  draft: Draft;
  patch: (p: Partial<Draft>) => void;
  startFor: (venueId: string, avail?: Availability) => void;
  reset: () => void;
}
const DraftCtx = createContext<Ctx | null>(null);

export function DraftProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<Draft>(load);
  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(draft));
    } catch {
      /* e'tiborsiz */
    }
  }, [draft]);
  const patch = useCallback((p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p })), []);
  const startFor = useCallback(
    (venueId: string, avail: Availability = { booked: [], pending: [] }) =>
      setDraft((d) => (d.venueId === venueId ? d : { ...EMPTY, brief: d.brief, venueId, ...prefill(d.brief, avail) })),
    [],
  );
  const reset = useCallback(() => setDraft(EMPTY), []);
  const value = useMemo(() => ({ draft, patch, startFor, reset }), [draft, patch, startFor, reset]);
  return <DraftCtx.Provider value={value}>{children}</DraftCtx.Provider>;
}

export function useDraft(): Ctx {
  const c = useContext(DraftCtx);
  if (!c) throw new Error("DraftProvider yo'q");
  return c;
}
