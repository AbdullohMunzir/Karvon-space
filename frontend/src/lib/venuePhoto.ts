/** Real maydon va arxitektura turiga mos fotografiya tanlaydi. */
export function venuePhoto(venueId?: string | null, archType?: string | null): string {
  const id = (venueId ?? "").toLowerCase();
  const arch = (archType ?? "").toLowerCase();
  if (id.includes("caex") || id.includes("tsh-1") || arch === "expo") return "/venues/caex-hall.jpg";
  if (id.includes("sam") || arch === "congress") return "/venues/samarkand-congress.jpg";
  if (id.includes("amir") || id.includes("zomin") || arch === "resort") return "/venues/amirsoy-retreat.jpg";
  return "/venues/tashkent-ballroom.jpg";
}
