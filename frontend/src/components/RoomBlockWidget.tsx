import { useEffect } from "react";
import { quoteRoomBlock } from "../api/endpoints";
import type { RoomBlock } from "../api/types";
import { useAsync } from "../hooks/useAsync";
import { useDebounced } from "../hooks/useDebounced";
import { formatInt, formatUZS } from "../lib/format";
import { useI18n } from "../state/i18n";
import { IconWarn } from "./Icons";
import { Card, ErrorBox, fieldClass } from "./Ui";

interface Props {
  venueId: string; rooms: number; nights: number; startDay: number | null; startDate?: string | null; poolRooms: number; baseRooms: number;
  onRooms: (n: number) => void; onResult: (r: RoomBlock | null) => void;
}

export function RoomBlockWidget({ venueId, rooms, nights, startDay, startDate, poolRooms, baseRooms, onRooms, onResult }: Props) {
  const { lang, tr } = useI18n();
  const debounced = useDebounced(rooms, 300);
  const q = useAsync(
    (s) =>
      quoteRoomBlock(
        {
          venue_id: venueId,
          required_rooms: debounced,
          nights,
          ...(startDate ? { start_date: startDate } : startDay ? { start_day: startDay } : {}),
        },
        s,
      ),
    [venueId, debounced, nights, startDay, startDate],
    debounced > 0,
  );
  const result = debounced > 0 ? q.data : undefined;
  useEffect(() => { onResult(debounced > 0 ? q.data ?? null : null); }, [q.data, debounced]); // eslint-disable-line react-hooks/exhaustive-deps
  const max = Math.max(poolRooms + 100, 300);

  return (
    <Card>
      <h2 className="text-base font-bold">{tr("Split Room Block: xonalar", "Split Room Block: номера", "Split Room Block: rooms")}</h2>
      <p className="mt-1 text-sm text-ink2">
        {tr(
          `Maydonning o‘zida `,
          `На самой площадке `,
          `On-site capacity is `,
        )}
        <b className="tnum">{baseRooms}</b>
        {tr(
          " xona bor. Yetmasa, qo‘shni mehmonxonalardan avtomatik yig‘iladi.",
          " номеров. При нехватке система автоматически соберёт квоту из соседних отелей.",
          " rooms. Any overflow is automatically split across nearby partner hotels.",
        )}
      </p>

      <div className="mt-4 grid grid-cols-[1fr_120px] items-center gap-4">
        <input type="range" min={0} max={max} step={5} value={Math.min(rooms, max)} onChange={(e) => onRooms(Number(e.target.value))} aria-label={tr("Kerakli xonalar (slayder)", "Нужные номера (ползунок)", "Required rooms (slider)")} className="w-full accent-brand" />
        <input type="number" min={0} max={5000} inputMode="numeric" value={rooms} aria-label={tr("Kerakli xonalar soni", "Количество номеров", "Required rooms count")} onChange={(e) => onRooms(Math.max(0, Math.min(5000, Number(e.target.value) || 0)))} className={`${fieldClass} tnum`} />
      </div>

      {q.error && <div className="mt-4"><ErrorBox error={q.error} onRetry={q.reload} /></div>}
      {debounced === 0 && <p className="mt-4 text-sm text-ink2">{tr("Xona kerak bo‘lsa, sonini kiriting.", "Если нужны номера, укажите количество.", "Enter room count if accommodation is needed.")}</p>}

      {result && (
        <div className={`mt-4 ${q.loading ? "opacity-60" : ""}`} aria-live="polite">
          <ul className="space-y-2" aria-label={tr("Xona taqsimoti", "Распределение номеров", "Room allocation")}>
            {result.allocations.map((a) => (
              <li key={a.hotel_id} className="rounded-xl bg-sand p-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 truncate text-sm font-semibold">{a.hotel_name}</p>
                  <p className="tnum shrink-0 text-sm font-bold">{a.rooms} {tr("xona", "ном.", "rooms")}</p>
                </div>
                <div className="mt-2 h-1.5 rounded-full bg-line" role="presentation"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (a.rooms / Math.max(result.required_rooms, 1)) * 100)}%` }} /></div>
                <p className="mt-1.5 text-xs text-ink2">
                  <span className="tnum">{a.distance_km === 0 ? tr("Asosiy kompleks", "Основной комплекс", "Main complex") : `${a.distance_km} km`}</span> ·{" "}
                  <span className="tnum">{formatUZS(a.price_per_room_night, lang)}</span> / {tr("tun", "ночь", "night")} ·{" "}
                  <span className="tnum">{formatUZS(a.subtotal, lang)}</span>
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex items-baseline justify-between text-sm">
            <span>{tr(`Xonalar bloki (${result.nights} tun)`, `Блок номеров (${result.nights} ноч.)`, `Room block (${result.nights} nights)`)}</span>
            <b className="tnum text-base">{formatUZS(result.total_room_block_cost, lang)}</b>
          </p>
          {result.warning && (
            <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl bg-bad-bg p-3 text-sm font-semibold text-bad"><IconWarn className="mt-0.5 shrink-0" />{result.warning}</p>
          )}
          <p className="mt-3 text-xs text-ink2">
            {result.availability_checked
              ? tr("Mehmonxonalar bandligi tanlangan sana bo‘yicha tekshirildi. ", "Занятость отелей проверена на выбранные даты. ", "Hotel availability checked for selected dates. ")
              : tr("Sana tanlanmagan: bandlik tekshirilmadi. ", "Даты не выбраны: занятость не проверялась. ", "No dates selected: availability not checked. ")}
            {result.availability_note}
          </p>
        </div>
      )}
      {result && <p className="sr-only">{tr("Qoplangan:", "Покрыто:", "Covered:")} {formatInt(result.covered_rooms)} {tr("xona", "ном.", "rooms")}</p>}
    </Card>
  );
}
