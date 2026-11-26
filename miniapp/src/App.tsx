import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, decide, getDispatches, getMe } from "./api";
import { DispatchCard } from "./components/DispatchCard";
import { Notice, Skeleton, Tabs, Toast } from "./components/Ui";
import { useLiveUpdates } from "./hooks/useLiveUpdates";
import { authHeaders, confirmAction, getTg, haptic } from "./telegram";
import type { Decision, PartnerDispatch, PartnerMe } from "./types";

type Phase =
  | { name: "loading" }
  | { name: "outside" }
  | { name: "unauthorized" }
  | { name: "error"; message: string }
  | { name: "ready"; me: PartnerMe; items: PartnerDispatch[] };

const CONFIRM: Record<Decision, string> = {
  approved: "Buyurtmani tasdiqlaysizmi?",
  rejected: "Band deb belgilaysizmi? Zaxira hamkor bo‘lsa, so‘rov unga o‘tadi.",
};

export default function App() {
  const [phase, setPhase] = useState<Phase>({ name: "loading" });
  const [tab, setTab] = useState<"pending" | "all">("pending");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const deepLink = useRef(new URLSearchParams(window.location.search).get("d"));
  const [highlight, setHighlight] = useState<string | null>(deepLink.current);
  const firstLoad = useRef(true);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const say = useCallback((m: string) => {
    setToast(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const load = useCallback(async () => {
    try {
      const [me, items] = await Promise.all([getMe(), getDispatches("all")]);
      setPhase({ name: "ready", me, items });
      if (firstLoad.current) {
        firstLoad.current = false;
        const target = items.find((x) => x.id === deepLink.current);
        setTab(target ? (target.status === "pending" ? "pending" : "all") : items.some((x) => x.status === "pending") ? "pending" : "all");
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return setPhase({ name: "unauthorized" });
      // jonli yangilanishda xato bo'lsa, mavjud ma'lumot qoladi
      setPhase((p) => (p.name === "ready" ? p : { name: "error", message: e instanceof ApiError ? e.message : "Xatolik yuz berdi." }));
    }
  }, []);

  useEffect(() => {
    getTg()?.ready();
    getTg()?.expand();
    if (!Object.keys(authHeaders()).length) return setPhase({ name: "outside" });
    void load();
  }, [load]);

  useLiveUpdates(() => void load(), phase.name === "ready");

  useEffect(() => {
    if (!highlight || phase.name !== "ready") return;
    document.getElementById(`d-${highlight}`)?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    const t = setTimeout(() => setHighlight(null), 3500);
    return () => clearTimeout(t);
  }, [highlight, phase.name]);

  const onDecide = useCallback(async (d: PartnerDispatch, decision: Decision) => {
    if (busyId || !(await confirmAction(CONFIRM[decision]))) return;
    setBusyId(d.id);
    try {
      const r = await decide(d.id, decision);
      setPhase((p) => (p.name === "ready" ? { ...p, items: p.items.map((x) => (x.id === d.id ? r.dispatch : x)) } : p));
      say(r.message);
      haptic(decision === "approved" ? "success" : "warning");
      void load(); // boshqa buyurtmalar ham o'zgargan bo'lishi mumkin (masalan zaxiraga o'tish)
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, "ERROR", "Xatolik yuz berdi.");
      say(err.message);
      haptic("error");
      if (err.status === 401) setPhase({ name: "unauthorized" });
      else if (err.code === "DISPATCH_ALREADY_DECIDED" || err.code === "BOOKING_CLOSED") void load();
    } finally {
      setBusyId(null);
    }
  }, [busyId, load, say]);

  const body = useMemo(() => {
    switch (phase.name) {
      case "loading": return <Skeleton />;
      case "outside":
        return <Notice title="Telegram ichida oching">Bu ilova faqat Telegram’dagi KARVON botidan ochiladi. Botda «Ilovada ochish» tugmasini bosing.</Notice>;
      case "unauthorized":
        return <Notice title="Kirish tasdiqlanmadi">Ilovani Telegram’dagi KARVON botidan qayta oching. Muammo davom etsa, KARVON administratoriga yozing.</Notice>;
      case "error":
        return <Notice title="Yuklab bo‘lmadi" action={<button type="button" onClick={() => { setPhase({ name: "loading" }); void load(); }} className="min-h-11 rounded-xl bg-brand px-5 text-sm font-semibold text-white">Qayta urinish</button>}>{phase.message}</Notice>;
      case "ready": {
        const { me, items } = phase;
        if (!me.entities.length) {
          return <Notice title="Hamkor ulanmagan">Siz hali hech bir hamkorga ulanmagansiz. KARVON administratoridan taklif havolasini oling va botda oching.</Notice>;
        }
        const pending = items.filter((x) => x.status === "pending");
        const shown = tab === "pending" ? pending : items;
        return (
          <>
            <Tabs value={tab} onChange={setTab} items={[{ id: "pending", label: "Kutilmoqda", count: pending.length }, { id: "all", label: "Hammasi" }]} />
            {shown.length === 0 ? (
              <div className="mt-4">
                <Notice title={tab === "pending" ? "Kutilayotgan buyurtma yo‘q" : "Buyurtmalar yo‘q"}>Yangi buyurtma kelganda bu yerda ko‘rinadi va botga xabar keladi.</Notice>
              </div>
            ) : (
              <ul className="mt-4 space-y-3">
                {shown.map((d) => <DispatchCard key={d.id} d={d} busy={busyId === d.id} highlighted={highlight === d.id} onDecide={onDecide} />)}
              </ul>
            )}
          </>
        );
      }
    }
  }, [phase, tab, busyId, highlight, onDecide, load]);

  const names = phase.name === "ready" ? phase.me.entities.map((e) => e.name) : [];
  return (
    <div className="mx-auto min-h-screen max-w-md px-4 pb-24 pt-4">
      <header className="mb-4 flex items-center gap-3">
        <img src={`${import.meta.env.BASE_URL}karvon-mark.svg`} alt="" className="h-9 w-9" />
        <div className="min-w-0">
          <h1 className="text-lg font-bold leading-tight">KARVON hamkor</h1>
          {names.length > 0 && (
            <p className="truncate text-xs text-hint">{names[0]}{names.length > 1 ? ` va yana ${names.length - 1} ta` : ""}</p>
          )}
        </div>
      </header>
      <main>{body}</main>
      <Toast message={toast} />
    </div>
  );
}
