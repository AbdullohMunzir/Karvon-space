import { useState } from "react";
import { Link } from "react-router-dom";
import { getBookings, resetDemo } from "../api/endpoints";
import { BookingStatus } from "../components/StatusBadge";
import { Card, ErrorBox, Skeleton, buttonPrimary, buttonSecondary } from "../components/Ui";
import { useAsync } from "../hooks/useAsync";
import { useLiveUpdates } from "../hooks/useLiveUpdates";
import { bookingDatesLocalized, formatUZS } from "../lib/format";
import { useAuth } from "../state/auth";
import { useI18n } from "../state/i18n";

export const bookingDates = (iso: string, days: number) => bookingDatesLocalized(iso, days, "uz");

export default function BookingsPage() {
  const { lang, tr } = useI18n();
  const { user } = useAuth();
  const q = useAsync((s) => getBookings(s), []);
  const [msg, setMsg] = useState<string | null>(null);
  useLiveUpdates(q.reload);
  const items = q.data ?? [];

  const reset = async () => {
    if (
      !window.confirm(
        tr(
          "Demo holat tiklanadi: barcha bronlar o‘chadi va sanalar bo‘shaydi. Davom etasizmi?",
          "Демо-данные будут сброшены: все бронирования удалятся и даты освободятся. Продолжить?",
          "Demo state will reset: all bookings will be cleared and dates freed. Continue?",
        ),
      )
    ) {
      return;
    }
    try {
      await resetDemo();
      setMsg(tr("Demo holat tiklandi.", "Демо-данные восстановлены.", "Demo state restored."));
      q.reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">
          {user?.role === "admin" ? tr("Barcha bronlar", "Все бронирования", "All bookings") : tr("Mening bronlarim", "Мои бронирования", "My bookings")}
        </h1>
        {user?.role === "admin" && (
          <button type="button" onClick={reset} className={buttonSecondary}>
            {tr("Demo holatni tiklash", "Сбросить демо", "Reset demo")}
          </button>
        )}
      </div>
      {msg && <p role="status" className="mb-4 rounded-xl bg-ok-bg p-3 text-sm font-semibold text-ok">{msg}</p>}
      {q.error && !q.data && <ErrorBox error={q.error} onRetry={q.reload} />}
      {!q.data && !q.error && <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>}
      {q.data && items.length === 0 && (
        <Card className="text-center">
          <h2 className="text-base font-bold">{tr("Hali bron yo‘q", "Пока нет бронирований", "No bookings yet")}</h2>
          <p className="mt-2 text-sm text-ink2">
            {tr(
              "Maydonni tanlab, sana va xizmatlarni belgilang: smeta va bron shu yerda ko‘rinadi.",
              "Выберите площадку, даты и услуги: смета и бронь появятся здесь.",
              "Select a venue, dates, and services: your quote and booking will appear here.",
            )}
          </p>
          <Link to="/" className={`${buttonPrimary} mt-4`}>{tr("Maydon tanlash", "Выбрать площадку", "Choose venue")}</Link>
        </Card>
      )}
      {items.length > 0 && (
        <ul className="space-y-3" aria-label={tr("Bronlar", "Бронирования", "Bookings")}>
          {items.map((b) => (
            <li key={b.id}>
              <Link to={`/bookings/${b.id}`} className="grid items-center gap-3 rounded-2xl border border-line bg-card p-4 hover:shadow-sm md:grid-cols-[1.4fr_1.2fr_1fr_auto]">
                <div className="min-w-0">
                  <p className="tnum text-xs text-ink2">#{b.id}</p>
                  <p className="truncate font-bold">{b.venue_name ?? b.venue_id}</p>
                  <p className="truncate text-xs text-ink2">{b.org_name}</p>
                </div>
                <p className="tnum text-sm font-semibold">{bookingDatesLocalized(b.date_start, b.duration_days, lang)}</p>
                <p className="tnum text-sm font-bold">{formatUZS(b.total_price, lang)}</p>
                <BookingStatus status={b.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
