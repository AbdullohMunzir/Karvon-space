import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getBookings, getVenues } from "../api/endpoints";
import type { Booking, VenueListItem } from "../api/types";
import { formatUZS } from "../lib/format";
import { useI18n } from "../state/i18n";
import { IconArrow, IconBuilding, IconCalendar, IconClose, IconDocument, IconSearch, IconSend, IconWallet } from "./Icons";

export function CommandSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { lang, tr } = useI18n();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [venues, setVenues] = useState<VenueListItem[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const ctl = new AbortController();
    setLoading(true);
    Promise.allSettled([getVenues({}, ctl.signal), getBookings(ctl.signal)])
      .then(([v, b]) => {
        if (ctl.signal.aborted) return;
        if (v.status === "fulfilled") setVenues(v.value.items);
        if (b.status === "fulfilled") setBookings(b.value);
      })
      .finally(() => {
        if (!ctl.signal.aborted) setLoading(false);
      });
    return () => ctl.abort();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const q = query.trim().toLowerCase();

  const quickActions = useMemo(
    () => [
      { label: tr("Yangi tadbir yaratish (Zal tanlash)", "Создать событие (выбор зала)", "Create new event (pick venue)"), to: "/venues", icon: <IconBuilding /> },
      { label: tr("Yagona smeta va bron", "Единая смета и бронь", "Unified quote & checkout"), to: "/booking", icon: <IconWallet /> },
      { label: tr("Bronlar va hamkor javoblari", "Брони и ответы партнёров", "Bookings & partner replies"), to: "/bookings", icon: <IconCalendar /> },
      { label: tr("Telegram Bot (Live hamkorlar)", "Telegram Бот (Live партнёры)", "Telegram Bot (Live partners)"), to: "/telegram-bot", icon: <IconSend /> },
      { label: tr("Shartnomalar (Didox)", "Договоры (Didox)", "Contracts (Didox)"), to: "/documents", icon: <IconDocument /> },
    ],
    [tr],
  );

  const matchedVenues = useMemo(
    () => venues.filter((v) => !q || v.name.toLowerCase().includes(q) || v.city.toLowerCase().includes(q)).slice(0, 5),
    [venues, q],
  );
  const matchedBookings = useMemo(
    () =>
      bookings
        .filter((b) => !q || b.id.toLowerCase().includes(q) || (b.venue_name ?? "").toLowerCase().includes(q) || b.org_name.toLowerCase().includes(q))
        .slice(0, 4),
    [bookings, q],
  );

  if (!open) return null;

  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-espresso-deep/55 px-4 pt-20 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label={tr("Tezkor qidiruv", "Быстрый поиск", "Quick search")}>
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-line bg-card shadow-2xl">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <IconSearch className="h-5 w-5 text-brand" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr("Maydon, shahar yoki bron raqamini qidiring…", "Поиск площадки, города или номера брони…", "Search venue, city, or booking ID…")}
            className="w-full bg-transparent text-sm text-ink placeholder:text-ink2 focus:outline-none"
          />
          <button type="button" onClick={onClose} aria-label={tr("Yopish", "Закрыть", "Close")} className="grid h-8 w-8 place-items-center rounded-lg text-ink2 hover:bg-sand">
            <IconClose />
          </button>
        </div>

        <div className="max-h-[65vh] divide-y divide-line overflow-y-auto p-3">
          {!q && (
            <div className="pb-3">
              <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink2">{tr("Tezkor harakatlar", "Быстрые действия", "Quick actions")}</p>
              <div className="grid gap-1 sm:grid-cols-2">
                {quickActions.map((a) => (
                  <button
                    key={a.to}
                    type="button"
                    onClick={() => go(a.to)}
                    className="flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-ink hover:bg-peach hover:text-brand"
                  >
                    <span className="flex items-center gap-2.5">{a.icon}{a.label}</span>
                    <IconArrow className="h-3.5 w-3.5 opacity-60" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {loading && <p className="px-3 py-4 text-xs text-ink2">{tr("Qidiruv bazasi yuklanmoqda…", "Загрузка базы поиска…", "Loading search index…")}</p>}

          {matchedVenues.length > 0 && (
            <div className="py-3">
              <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink2">{tr("Maydonlar", "Площадки", "Venues")}</p>
              {matchedVenues.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => go(`/venues/${v.id}`)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left hover:bg-sand"
                >
                  <div>
                    <p className="text-sm font-semibold text-ink">{v.name}</p>
                    <p className="text-xs text-ink2">{v.city} · {v.capacity} {tr("o‘rin", "мест", "seats")}</p>
                  </div>
                  <span className="tnum text-xs font-semibold text-brand">{formatUZS(v.price_per_day, lang)}</span>
                </button>
              ))}
            </div>
          )}

          {matchedBookings.length > 0 && (
            <div className="py-3">
              <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink2">{tr("Bronlar", "Бронирования", "Bookings")}</p>
              {matchedBookings.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => go(`/bookings/${b.id}`)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left hover:bg-sand"
                >
                  <div>
                    <p className="text-sm font-semibold text-ink">{b.event_title || b.venue_name || b.id}</p>
                    <p className="text-xs text-ink2">{b.org_name} · {b.id}</p>
                  </div>
                  <span className="tnum text-xs font-semibold text-ink">{formatUZS(b.total_price, lang)}</span>
                </button>
              ))}
            </div>
          )}

          {!loading && q && matchedVenues.length === 0 && matchedBookings.length === 0 && (
            <p className="px-3 py-6 text-center text-sm text-ink2">
              {tr(`«${query}» bo‘yicha natija topilmadi.`, `По запросу «${query}» ничего не найдено.`, `No results found for “${query}”.`)}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
