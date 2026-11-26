import type { BookingInput } from "../api/types";
import type { Draft } from "../state/draft";

/** Qoralamani backend so'roviga aylantiradi. Faqat TANLOVLAR yuboriladi: narx hech qachon mijozdan olinmaydi. */
export function draftToInput(d: Draft): BookingInput | null {
  if (!d.venueId || (d.startDay === null && !d.startDate)) return null;
  const expoOn = d.std + d.vip > 0;
  const volCount = d.volunteersCount ?? 0;
  const poly = d.polygraphy;
  const polyTotal = poly
    ? poly.banner_count + poly.rollup_count + poly.x_stand_count + poly.delegate_pack_count
    : 0;
  return {
    venue_id: d.venueId,
    ...(d.spaceId ? { space_id: d.spaceId } : {}),
    ...(d.startDate ? { start_date: d.startDate } : { start_day: d.startDay! }),
    duration_days: d.duration,
    ...(d.timeSlot ? { time_slot: d.timeSlot } : {}),
    ...(d.withHost ? { with_host: true } : {}),
    addon_ids: d.addonIds,
    ...(d.rooms > 0 ? { room_block_override: d.rooms } : {}),
    ...(expoOn ? { expo_config: { std_booths_3x3: d.std, vip_booths_6x3: d.vip, setup_days: d.setupDays } } : {}),
    ...(volCount > 0 ? { volunteers_config: { count: volCount } } : {}),
    ...(poly && polyTotal > 0 ? { polygraphy_config: poly } : {}),
  };
}
