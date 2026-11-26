// KARVON Full Interactive Prototype — B2B MICE Operating System
// Modules: Catalog + Zoomable 14-Region Map (incl. Tashkent City & Region), Live Multi-Day Calendar,
// Split Room Block, Expo Booth/kW SaaS Configurator, Structured Brief Parser + Route Optimizer,
// All-in-One 12% QQS + STIR + Print A4 Contract, Multi-Vendor Telegram Dispatch + Auto Backup.

const DATA = window.KARVON_DATA;

// Snapshot clean initial calendars & bookings for Demo Reset
const INITIAL_SNAPSHOT = {
  venuesCalendars: DATA.venues.map(v => ({
    id: v.id,
    bookedDays: [...v.bookedDays],
    pendingDays: [...v.pendingDays]
  })),
  bookings: JSON.parse(JSON.stringify(DATA.initialBookings))
};

const state = {
  role: "organizer",
  activeScreen: "catalog",
  mapZoom: "all", // "all" | "valley"
  highlightedVenueId: "v-tsh-1",
  selectedVenueId: "v-far-1",
  selectedDay: 16,
  durationDays: 2, // 1 | 2 | 3 consecutive event days
  requiredRooms: 180,
  expoEnabled: true,
  expoStdBooths: 20,
  expoVipBooths: 4,
  expoSetupDays: 1, // 0 | 1 | 2 preceding setup days
  showExpoQr: false,
  bundleMode: "single", // single | route
  selectedAddonIds: new Set(["a-far-travel"]),
  aiSelectedRegions: new Set(["fargona"]),
  aiGeneratedStops: [],
  aiParsedBrief: null,
  tgChannel: "all", // all | venue | hotel | services
  orgName: "Silk Road Consulting Group MChJ",
  orgInn: "309482715",
  bookings: JSON.parse(JSON.stringify(DATA.initialBookings))
};

let dispatchSeq = 900;

// Unified 1.8px Stroke Vector Icon Set (zero colored emojis)
const ICONS = {
  arrowRight: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
  users: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  bed: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4v16"/><path d="M2 8h18a2 2 0 0 1 2 2v10"/><path d="M2 17h20"/><path d="M6 8v9"/></svg>`,
  maximize: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`,
  calendar: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
  mapPin: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`,
  zap: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  grid: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`,
  qr: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14v3h-3M14 20h6"/></svg>`,
  check: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  x: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  plus: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  refresh: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`,
  shieldCheck: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>`,
  alertCircle: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`
};

function formatUZS(num) {
  return Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " so‘m";
}

function formatInt(num) {
  return Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function getVenue(id) {
  return DATA.venues.find(v => v.id === id) || DATA.venues[0];
}

function getNextAvailableDay(v, fromDay = 10) {
  for (let d = fromDay; d <= 31; d++) {
    if (!v.bookedDays.includes(d) && !v.pendingDays.includes(d)) return d;
  }
  for (let d = 1; d < fromDay; d++) {
    if (!v.bookedDays.includes(d) && !v.pendingDays.includes(d)) return d;
  }
  return null;
}

function showToast(text) {
  const el = document.getElementById("toast-box");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.remove("show"), 3200);
}

function computeContractHash(str) {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h1 ^= str.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193) >>> 0;
  }
  const hex1 = h1.toString(16).padStart(8, "0");
  const hex2 = ((h1 * 2654435761) >>> 0).toString(16).padStart(8, "0");
  return `sha256:${hex1}${hex2}...${hex1.slice(0, 5)}`;
}

function distanceKm(r1Key, r2Key) {
  const a = DATA.regions[r1Key];
  const b = DATA.regions[r2Key];
  const toRad = d => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s)) * 1.18);
}

// =========================================================
// CORE B2B ENGINES: SPLIT ROOM BLOCK & EXPO SAAS
// =========================================================
function computeSplitRoomBlock(venue, requiredRooms, nights) {
  const req = Math.max(0, parseInt(requiredRooms, 10) || 0);
  const n = Math.max(1, parseInt(nights, 10) || 1);
  if (req === 0) {
    return { requiredRooms: 0, coveredRooms: 0, isSplit: false, shortage: 0, allocations: [], totalCost: 0 };
  }

  const hotels = [...(venue.partnerHotels || [])].sort((a, b) => a.distanceKm - b.distanceKm);
  let remaining = req;
  const allocations = [];
  let totalCost = 0;

  for (const h of hotels) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, h.totalRooms);
    if (take > 0) {
      const subtotal = take * n * h.pricePerRoomNight;
      allocations.push({
        id: h.id,
        name: h.name,
        distanceKm: h.distanceKm,
        rooms: take,
        capacity: h.totalRooms,
        pricePerRoomNight: h.pricePerRoomNight,
        subtotal
      });
      totalCost += subtotal;
      remaining -= take;
    }
  }

  return {
    requiredRooms: req,
    coveredRooms: req - remaining,
    isSplit: allocations.length > 1,
    shortage: remaining,
    allocations,
    totalCost
  };
}

function computeExpoQuote(venue, stdBooths, vipBooths, setupDays) {
  const std = Math.max(0, parseInt(stdBooths, 10) || 0);
  const vip = Math.max(0, parseInt(vipBooths, 10) || 0);
  const setup = Math.max(0, Math.min(2, parseInt(setupDays, 10) || 0));

  const netSqm = std * 9 + vip * 18;
  const usedSqm = Math.round(netSqm * 1.45);
  const usedKw = +(std * 1.2 + vip * 2.5).toFixed(1);
  const boothCost = std * 450000 + vip * 950000;
  const setupCost = Math.round(setup * venue.pricePerDay * 0.5);
  const totalExpoCost = boothCost + setupCost;

  const sqmValid = usedSqm <= venue.zones.expoSqm;
  const kwValid = usedKw <= venue.maxKw;

  return {
    std,
    vip,
    setup,
    netSqm,
    usedSqm,
    maxSqm: venue.zones.expoSqm,
    sqmPct: Math.min(100, Math.round((usedSqm / venue.zones.expoSqm) * 100)),
    usedKw,
    maxKw: venue.maxKw,
    kwPct: Math.min(100, Math.round((usedKw / venue.maxKw) * 100)),
    boothCost,
    setupCost,
    totalExpoCost,
    sqmValid,
    kwValid,
    isValid: sqmValid && kwValid
  };
}

// =========================================================
// 4 ARCHITECTURAL MICE BLUEPRINTS (Top y:0..48 safe zone)
// =========================================================
function buildVenueIllustration(v) {
  const [accent, dark, tint] = v.palette;

  if (v.archType === "congress") {
    return `
    <svg viewBox="0 0 320 156" preserveAspectRatio="xMidYMax meet" style="background:${tint};">
      <rect width="320" height="156" fill="${tint}"/>
      <path d="M 40 48 L 280 48 M 56 53 L 264 53" stroke="${dark}" stroke-width="1.3" opacity="0.16"/>
      <rect x="34" y="62" width="44" height="30" rx="3.5" fill="${dark}" opacity="0.82"/>
      <rect x="38" y="65" width="36" height="24" rx="2" fill="${accent}" opacity="0.85"/>
      <rect x="242" y="62" width="44" height="30" rx="3.5" fill="${dark}" opacity="0.82"/>
      <rect x="246" y="65" width="36" height="24" rx="2" fill="${accent}" opacity="0.85"/>
      <rect x="86" y="58" width="148" height="38" rx="4.5" fill="#FFFFFF" stroke="${dark}" stroke-width="1.6" stroke-opacity="0.22"/>
      <rect x="92" y="62" width="136" height="30" rx="2.5" fill="${accent}" opacity="0.18"/>
      <rect x="148" y="80" width="24" height="13" rx="2" fill="${accent}"/>
      <rect x="28" y="101" width="264" height="4" rx="2" fill="${dark}" opacity="0.72"/>
      <g fill="${dark}" opacity="0.2">
        <rect x="54" y="113" width="60" height="4.5" rx="1.5"/><rect x="130" y="113" width="60" height="4.5" rx="1.5"/><rect x="206" y="113" width="60" height="4.5" rx="1.5"/>
        <rect x="44" y="124" width="68" height="4.5" rx="1.5"/><rect x="126" y="124" width="68" height="4.5" rx="1.5"/><rect x="208" y="124" width="68" height="4.5" rx="1.5"/>
        <rect x="34" y="135" width="76" height="4.5" rx="1.5"/><rect x="122" y="135" width="76" height="4.5" rx="1.5"/><rect x="210" y="135" width="76" height="4.5" rx="1.5"/>
      </g>
    </svg>`;
  }

  if (v.archType === "expo") {
    return `
    <svg viewBox="0 0 320 156" preserveAspectRatio="xMidYMax meet" style="background:${tint};">
      <rect width="320" height="156" fill="${tint}"/>
      <path d="M 32 50 L 288 50 M 32 58 L 288 58" stroke="${dark}" stroke-width="1.6" opacity="0.22"/>
      <path d="M 48 50 L 68 58 L 88 50 L 108 58 L 128 50 L 148 58 L 168 50 L 188 58 L 208 50 L 228 58 L 248 50 L 268 58" fill="none" stroke="${dark}" stroke-width="1.3" opacity="0.26"/>
      <rect x="38" y="68" width="72" height="37" rx="3.5" fill="#FFFFFF" stroke="${dark}" stroke-opacity="0.18" stroke-width="1.4"/>
      <rect x="38" y="68" width="72" height="9.5" rx="2.5" fill="${accent}"/>
      <rect x="46" y="83" width="28" height="15" rx="2" fill="${accent}" opacity="0.2"/>
      <rect x="124" y="64" width="72" height="41" rx="3.5" fill="#FFFFFF" stroke="${accent}" stroke-width="1.6"/>
      <rect x="124" y="64" width="72" height="10.5" rx="2.5" fill="${dark}"/>
      <rect x="134" y="81" width="52" height="17" rx="2" fill="${accent}" opacity="0.2"/>
      <rect x="210" y="68" width="72" height="37" rx="3.5" fill="#FFFFFF" stroke="${dark}" stroke-opacity="0.18" stroke-width="1.4"/>
      <rect x="210" y="68" width="72" height="9.5" rx="2.5" fill="${accent}"/>
      <rect x="218" y="83" width="28" height="15" rx="2" fill="${accent}" opacity="0.2"/>
      <rect x="28" y="109" width="264" height="4" rx="2" fill="${dark}" opacity="0.7"/>
      <circle cx="80" cy="129" r="6" fill="${accent}" opacity="0.28"/><circle cx="160" cy="129" r="6" fill="${accent}" opacity="0.28"/><circle cx="240" cy="129" r="6" fill="${accent}" opacity="0.28"/>
    </svg>`;
  }

  if (v.archType === "hotel") {
    return `
    <svg viewBox="0 0 320 156" preserveAspectRatio="xMidYMax meet" style="background:${tint};">
      <rect width="320" height="156" fill="${tint}"/>
      <rect x="76" y="48" width="168" height="24" rx="3.5" fill="#FFFFFF" stroke="${dark}" stroke-opacity="0.16" stroke-width="1.4"/>
      <g fill="${accent}" opacity="0.44">
        <rect x="88" y="54" width="12" height="7" rx="1.5"/><rect x="108" y="54" width="12" height="7" rx="1.5"/>
        <rect x="128" y="54" width="12" height="7" rx="1.5"/><rect x="148" y="54" width="12" height="7" rx="1.5"/>
        <rect x="168" y="54" width="12" height="7" rx="1.5"/><rect x="188" y="54" width="12" height="7" rx="1.5"/>
        <rect x="208" y="54" width="12" height="7" rx="1.5"/>
      </g>
      <rect x="44" y="74" width="232" height="36" rx="4.5" fill="#FFFFFF" stroke="${dark}" stroke-opacity="0.18" stroke-width="1.6"/>
      <path d="M 60 107 L 60 86 Q 74 79 88 86 L 88 107 Z" fill="${accent}" opacity="0.24"/>
      <path d="M 232 107 L 232 86 Q 246 79 260 86 L 260 107 Z" fill="${accent}" opacity="0.24"/>
      <path d="M 104 107 L 104 83 Q 160 71 216 83 L 216 107 Z" fill="${accent}" opacity="0.86"/>
      <rect x="128" y="88" width="64" height="13" rx="2" fill="#FFFFFF" opacity="0.92"/>
      <rect x="32" y="110" width="256" height="4" rx="2" fill="${dark}" opacity="0.82"/>
      <g fill="${dark}" opacity="0.2">
        <circle cx="84" cy="131" r="8"/><circle cx="134" cy="131" r="8"/><circle cx="186" cy="131" r="8"/><circle cx="236" cy="131" r="8"/>
      </g>
    </svg>`;
  }

  return `
  <svg viewBox="0 0 320 156" preserveAspectRatio="xMidYMax meet" style="background:${tint};">
    <rect width="320" height="156" fill="${tint}"/>
    <path d="M 20 108 L 88 56 L 146 94 L 204 50 L 268 92 L 304 108 Z" fill="${accent}" opacity="0.14"/>
    <rect x="74" y="64" width="172" height="44" rx="5" fill="#FFFFFF" stroke="${dark}" stroke-opacity="0.18" stroke-width="1.6"/>
    <rect x="88" y="73" width="144" height="25" rx="3" fill="${accent}" opacity="0.82"/>
    <rect x="102" y="78" width="116" height="14" rx="2" fill="#FFFFFF" opacity="0.25"/>
    <path d="M 32 108 L 32 88 L 50 77 L 68 88 L 68 108 Z" fill="${dark}" opacity="0.16"/>
    <path d="M 252 108 L 252 88 L 270 77 L 288 88 L 288 108 Z" fill="${dark}" opacity="0.16"/>
    <rect x="26" y="108" width="268" height="4" rx="2" fill="${dark}" opacity="0.82"/>
    <path d="M 60 126 Q 160 136 260 126 M 82 138 Q 160 146 238 138" fill="none" stroke="${accent}" stroke-width="2" opacity="0.32"/>
  </svg>`;
}

// =========================================================
// NAVIGATION & WORKSPACE SWITCHER
// =========================================================
function syncRoleUI(role) {
  state.role = role;
  document.getElementById("role-organizer").classList.toggle("active", role === "organizer");
  document.getElementById("role-owner").classList.toggle("active", role === "owner");
}

function switchScreen(screenId) {
  state.activeScreen = screenId;
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  const target = document.getElementById(`screen-${screenId}`);
  if (target) target.classList.add("active");

  if (screenId === "owner") {
    syncRoleUI("owner");
    document.querySelectorAll(".nav-tab").forEach(btn => btn.classList.remove("active"));
  } else {
    syncRoleUI("organizer");
    document.querySelectorAll(".nav-tab").forEach(btn => {
      const isDetailFromCatalog = screenId === "detail" && btn.dataset.screen === "catalog";
      btn.classList.toggle("active", btn.dataset.screen === screenId || isDetailFromCatalog);
    });
  }

  if (screenId === "catalog") renderCatalog();
  if (screenId === "detail") renderDetail();
  if (screenId === "ai-route") renderAIRouteScreen();
  if (screenId === "bundle") renderBundleScreen();
  if (screenId === "owner") renderOwnerScreen();

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function setRole(role) {
  if (role === "owner") {
    switchScreen("owner");
  } else {
    switchScreen("catalog");
  }
}

function initFilters() {
  const regionSel = document.getElementById("filter-region");
  Object.entries(DATA.regions).forEach(([key, info]) => {
    const opt = document.createElement("option");
    opt.value = key;
    opt.textContent = info.name;
    regionSel.appendChild(opt);
  });

  const daySel = document.getElementById("filter-day");
  for (let d = 1; d <= 31; d++) {
    const opt = document.createElement("option");
    opt.value = String(d);
    opt.textContent = `${d}-dekabr, 2026`;
    daySel.appendChild(opt);
  }

  const aiStartSel = document.getElementById("ai-start-day");
  for (let d = 1; d <= 26; d++) {
    const opt = document.createElement("option");
    opt.value = String(d);
    opt.textContent = `${d}-dekabr, 2026`;
    if (d === 16) opt.selected = true;
    aiStartSel.appendChild(opt);
  }

  const chipsWrap = document.getElementById("ai-region-chips");
  Object.entries(DATA.regions).forEach(([key, info]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip-toggle";
    btn.dataset.region = key;
    btn.onclick = () => {
      if (state.aiSelectedRegions.has(key)) {
        if (state.aiSelectedRegions.size <= 1) {
          showToast("Kamida 1 ta viloyat tanlangan bo‘lishi kerak");
          return;
        }
        state.aiSelectedRegions.delete(key);
      } else {
        state.aiSelectedRegions.add(key);
      }
      renderRegionChips();
      generateAIRoute();
    };
    chipsWrap.appendChild(btn);
  });
  renderRegionChips();
}

function renderRegionChips() {
  document.querySelectorAll("#ai-region-chips .chip-toggle").forEach(btn => {
    const key = btn.dataset.region;
    const selected = state.aiSelectedRegions.has(key);
    btn.classList.toggle("selected", selected);
    btn.innerHTML = `<span>${DATA.regions[key].name}</span><span>${selected ? ICONS.check : ICONS.plus}</span>`;
  });
}

function isVenueFreeForRange(v, startDay, duration = 1, setupDays = 0) {
  const first = startDay - setupDays;
  const last = startDay + duration - 1;
  if (first < 1 || last > 31) return false;
  for (let d = first; d <= last; d++) {
    if (v.bookedDays.includes(d) || v.pendingDays.includes(d)) return false;
  }
  return true;
}

function resetCatalogFilters() {
  document.getElementById("search-input").value = "";
  document.getElementById("filter-region").value = "all";
  document.getElementById("filter-day").value = "all";
  document.getElementById("filter-format").value = "all";
  document.getElementById("filter-cap").value = "0";
  renderCatalog();
}

// =========================================================
// SCREEN 1: CATALOG + INTERACTIVE ZOOMABLE MAP
// =========================================================
function setMapZoom(mode) {
  state.mapZoom = mode;
  document.getElementById("zoom-all").classList.toggle("active", mode === "all");
  document.getElementById("zoom-valley").classList.toggle("active", mode === "valley");

  if (mode === "valley" && state._lastFiltered) {
    const valleyKeys = new Set(["toshkent_city", "toshkent", "fargona", "namangan", "andijon", "sirdaryo", "jizzax", "samarqand"]);
    const current = getVenue(state.highlightedVenueId);
    if (!current || !valleyKeys.has(current.regionKey)) {
      const preferred =
        state._lastFiltered.find(v => v.regionKey === "toshkent_city") ||
        state._lastFiltered.find(v => v.regionKey === "fargona") ||
        state._lastFiltered.find(v => valleyKeys.has(v.regionKey));
      if (preferred) {
        state.highlightedVenueId = preferred.id;
        updateMapPreviewCard();
      }
    }
  }
  if (state._lastFiltered) renderCatalogMap(state._lastFiltered);
}

function renderCatalog() {
  const q = document.getElementById("search-input").value.trim().toLowerCase();
  const region = document.getElementById("filter-region").value;
  const dayVal = document.getElementById("filter-day").value;
  const filterDay = dayVal === "all" ? null : parseInt(dayVal, 10);
  const format = document.getElementById("filter-format").value;
  const minCap = parseInt(document.getElementById("filter-cap").value, 10) || 0;

  const hasActiveFilter = Boolean(q || region !== "all" || filterDay || format !== "all" || minCap > 0);
  const resetBtn = document.getElementById("filter-reset-btn");
  if (resetBtn) resetBtn.style.display = hasActiveFilter ? "inline-flex" : "none";

  const filtered = DATA.venues.filter(v => {
    const matchText = !q || v.name.toLowerCase().includes(q) || v.city.toLowerCase().includes(q);
    const matchReg = region === "all" || v.regionKey === region;
    const matchDay = !filterDay || isVenueFreeForRange(v, filterDay, 1, 0);
    const matchFmt = format === "all" || v.formats.includes(format);
    const matchCap = v.capacity >= minCap;
    return matchText && matchReg && matchDay && matchFmt && matchCap;
  });

  const totalRooms = filtered.reduce(
    (acc, v) => acc + (v.partnerHotels ? v.partnerHotels.reduce((s, h) => s + h.totalRooms, 0) : v.zones.rooms),
    0
  );
  document.getElementById("venue-count").textContent = `${filtered.length} ta`;
  document.getElementById("total-room-blocks").textContent = `${formatInt(totalRooms)} xona`;
  document.getElementById("map-filter-badge").textContent = filterDay
    ? `${filterDay}-dekabr kuni bo‘sh · ${filtered.length} ta maydon`
    : `Dekabr 2026 · ${filtered.length} ta maydon`;

  if (filtered.length && !filtered.some(v => v.id === state.highlightedVenueId)) {
    state.highlightedVenueId = filtered[0].id;
  }

  const grid = document.getElementById("venue-grid");
  if (!filtered.length) {
    grid.innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center;padding:36px 24px;">
      <strong style="font-size:16px;font-weight:600;">Tanlangan shartlarga mos bo‘sh maydon topilmadi</strong>
      <p style="color:var(--ink-secondary);margin-top:6px;font-size:13.5px;">Boshqa sana tanlang yoki filtrlarni tozalab ko‘ring.</p>
      <button type="button" class="btn btn-secondary btn-sm" style="margin-top:14px;" onclick="resetCatalogFilters()">Filtrlarni tozalash</button>
    </div>`;
  } else {
    grid.innerHTML = filtered
      .map(v => {
        const nextFree = getNextAvailableDay(v, 10);
        const isHl = state.highlightedVenueId === v.id;
        const dayBadge = filterDay
          ? `<span class="badge badge-emerald"><span class="status-dot"></span>${filterDay}-dek bo‘sh</span>`
          : nextFree
          ? `<span class="badge badge-emerald tnum"><span class="status-dot"></span>Eng yaqin: ${nextFree}-dek</span>`
          : `<span class="badge badge-crimson">To‘liq band</span>`;

        const cityPoolRooms = v.partnerHotels ? v.partnerHotels.reduce((s, h) => s + h.totalRooms, 0) : v.zones.rooms;
        return `
        <article class="venue-card ${isHl ? "highlighted" : ""}"
                 tabindex="0"
                 role="button"
                 aria-label="${v.name}, ${v.capacity} delegat"
                 onmouseenter="highlightMapVenue('${v.id}')"
                 onclick="openVenueDetail('${v.id}', ${filterDay || "null"})"
                 onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openVenueDetail('${v.id}', ${filterDay || "null"});}">
          <div class="venue-visual">
            ${buildVenueIllustration(v)}
            <div class="venue-badges">
              ${dayBadge}
              <span class="badge badge-sand">${v.archLabel}</span>
            </div>
          </div>
          <div class="venue-body">
            <div class="venue-meta-top">
              <span class="venue-region">${v.city}</span>
              <span class="venue-arch-type">${v.powerKw.replace("•", "·")}</span>
            </div>
            <h3 class="venue-title">${v.name}</h3>
            <div class="venue-specs-inline tnum">
              <span class="spec-datum">${ICONS.users} ${v.capacity} delegat</span>
              <span class="spec-datum" title="Asosiy + hamkor mehmonxonalar">${ICONS.bed} ${v.zones.rooms}/${cityPoolRooms} xona</span>
              <span class="spec-datum">${ICONS.maximize} ${formatInt(v.zones.expoSqm)} m²</span>
            </div>
            <div class="venue-footer">
              <div class="venue-price">
                <strong class="tnum">${formatUZS(v.pricePerDay)}</strong>
                <span>/ kun</span>
              </div>
              <button type="button" class="btn btn-sm card-cta" onclick="event.stopPropagation(); openVenueDetail('${v.id}', ${filterDay || "null"})">
                Kalendar ${ICONS.arrowRight}
              </button>
            </div>
          </div>
        </article>`;
      })
      .join("");
  }

  renderCatalogMap(filtered);
  updateMapPreviewCard();
}

function highlightMapVenue(venueId, scrollCard = false) {
  state.highlightedVenueId = venueId;
  updateMapPreviewCard();
  if (state._lastFiltered) renderCatalogMap(state._lastFiltered);
  document.querySelectorAll(".venue-card").forEach(el => {
    const match = el.getAttribute("onclick")?.includes(venueId);
    el.classList.toggle("highlighted", Boolean(match));
    if (match && scrollCard) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
}

function onMapPinClick(venueId) {
  if (state.highlightedVenueId === venueId) {
    openVenueDetail(venueId);
  } else {
    highlightMapVenue(venueId, true);
  }
}

function updateMapPreviewCard() {
  const v = getVenue(state.highlightedVenueId);
  const cityPool = v.partnerHotels ? v.partnerHotels.reduce((s, h) => s + h.totalRooms, 0) : v.zones.rooms;
  document.getElementById("map-preview-city").textContent = `${v.city} · ${v.archLabel}`;
  document.getElementById("map-preview-name").textContent = v.name;
  document.getElementById("map-preview-meta").textContent = `${v.capacity} delegat · ${cityPool} xona kvotasi · ${formatUZS(v.pricePerDay)} / kun`;
}

function renderCatalogMap(filteredList) {
  state._lastFiltered = filteredList;
  const svg = document.getElementById("catalog-map-svg");
  const isValley = state.mapZoom === "valley";
  svg.setAttribute("viewBox", isValley ? "430 155 315 182" : "0 0 760 440");

  const activeVenue = getVenue(state.highlightedVenueId);
  const activeRegionKey = activeVenue ? activeVenue.regionKey : null;

  const venueByRegion = new Map();
  const countByRegion = new Map();
  filteredList.forEach(v => {
    countByRegion.set(v.regionKey, (countByRegion.get(v.regionKey) || 0) + 1);
    if (!venueByRegion.has(v.regionKey) || v.id === state.highlightedVenueId) {
      venueByRegion.set(v.regionKey, v);
    }
  });

  const s = isValley ? 0.62 : 1;
  const swNormal = (1.2 * s).toFixed(2);
  const swActive = (2.1 * s).toFixed(2);

  const regionShapes = (DATA.regionPolygons || [])
    .map(rp => {
      const lookupKey = rp.regionKey;
      const isAct = lookupKey === activeRegionKey;
      const vMatch = venueByRegion.get(lookupKey);
      const fill = isAct ? "#FDECE6" : rp.regionKey === "toshkent_city" ? "#E8DFD1" : "#F2ECE1";
      const stroke = isAct ? "#D94E28" : "#C9B8A3";
      const sw = isAct ? swActive : swNormal;
      const handlers = vMatch
        ? `style="cursor:pointer;" onmouseenter="highlightMapVenue('${vMatch.id}')" onclick="onMapPinClick('${vMatch.id}')"`
        : "";
      return `<path d="${rp.d}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" ${handlers}/>`;
    })
    .join("");

  const renderPin = (v, isTop) => {
    const reg = DATA.regions[v.regionKey];
    const active = v.id === state.highlightedVenueId;
    const fill = active ? "#2D140E" : "#D94E28";
    const priceShort = (v.pricePerDay / 1000000).toFixed(1).replace(".0", "") + "M";
    const regionCount = countByRegion.get(v.regionKey) || 1;
    const labelText = regionCount > 1 ? `${reg.name} (${regionCount})` : reg.name;
    const lx = (reg.lx || 0) * s;
    const ly = (reg.ly || 18) * s;
    const px = (reg.px ?? 0) * s;
    const py = (reg.py ?? -33) * s;
    const labelAnchor = (reg.lx || 0) > 10 ? "start" : (reg.lx || 0) < -10 ? "end" : "middle";

    const rHalo = (14 * s).toFixed(2);
    const rDot = ((active ? 8.2 : 5.8) * s).toFixed(2);
    const dotSw = (2.1 * s).toFixed(2);
    const lblSize = ((active ? 11 : 10) * s).toFixed(2);
    const haloStroke = (3.4 * s).toFixed(2);

    const pillW = 52 * s;
    const pillH = 21 * s;
    const pillRx = 7 * s;
    const pillFont = (10.5 * s).toFixed(2);

    return `
    <g class="map-pin" transform="translate(${reg.x}, ${reg.y})" onclick="onMapPinClick('${v.id}')" onmouseenter="highlightMapVenue('${v.id}')">
      ${active ? `<circle cx="0" cy="0" r="${rHalo}" fill="#D94E28" opacity="0.2"/>` : ""}
      <circle cx="0" cy="0" r="${rDot}" fill="${fill}" stroke="#FFFFFF" stroke-width="${dotSw}"/>
      <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${labelAnchor}" fill="${active ? "#2D140E" : "#451914"}" font-size="${lblSize}" font-weight="${active ? "700" : "600"}" font-family="IBM Plex Sans, sans-serif" style="paint-order:stroke;stroke:#FAF7F2;stroke-width:${haloStroke}px;stroke-linejoin:round;">${labelText}</text>
      ${
        isTop
          ? `<rect class="pin-pill" x="${(px - pillW / 2).toFixed(1)}" y="${py.toFixed(1)}" width="${pillW.toFixed(1)}" height="${pillH.toFixed(1)}" rx="${pillRx.toFixed(1)}" fill="#2D140E" stroke="#FFFFFF" stroke-width="${(1.5 * s).toFixed(2)}"/>
             <text x="${px.toFixed(1)}" y="${(py + 14.2 * s).toFixed(1)}" text-anchor="middle" fill="#FFFFFF" font-size="${pillFont}" font-weight="600" font-family="IBM Plex Mono, monospace">${priceShort}</text>`
          : ""
      }
    </g>`;
  };

  const uniqueRegionVenues = Array.from(venueByRegion.values());
  const normalPins = uniqueRegionVenues.filter(v => v.id !== state.highlightedVenueId).map(v => renderPin(v, false)).join("");
  const activePinList = uniqueRegionVenues.filter(v => v.id === state.highlightedVenueId).map(v => renderPin(v, true)).join("");

  const tashRefPin = !venueByRegion.has("toshkent_city")
    ? `<g transform="translate(${DATA.regions.toshkent_city.x}, ${DATA.regions.toshkent_city.y})" opacity="0.55">
         <circle cx="0" cy="0" r="${(4.5 * s).toFixed(2)}" fill="#6B584C" stroke="#FFFFFF" stroke-width="${(1.6 * s).toFixed(2)}"/>
         <text x="${(DATA.regions.toshkent_city.lx * s).toFixed(1)}" y="${(DATA.regions.toshkent_city.ly * s).toFixed(1)}" text-anchor="end" fill="#6B584C" font-size="${(9.8 * s).toFixed(2)}" font-weight="600" font-family="IBM Plex Sans, sans-serif" style="paint-order:stroke;stroke:#FAF7F2;stroke-width:${(3 * s).toFixed(2)}px;">Toshkent sh.</text>
       </g>`
    : "";

  svg.innerHTML = `
    <g>${regionShapes}</g>
    ${tashRefPin}
    ${normalPins}
    ${activePinList}
  `;
}

// =========================================================
// SCREEN 2: VENUE DETAIL + SPLIT ROOM BLOCK + EKSPO SAAS + CALENDAR
// =========================================================
function openVenueDetail(venueId, preferredDay = null) {
  state.selectedVenueId = venueId;
  state.bundleMode = "single";
  const v = getVenue(venueId);

  const isExpoVenue = v.archType === "expo";
  state.durationDays = isExpoVenue ? 2 : 1;
  state.expoEnabled = isExpoVenue;
  state.expoStdBooths = isExpoVenue ? 20 : 0;
  state.expoVipBooths = isExpoVenue ? 4 : 0;
  state.expoSetupDays = isExpoVenue ? 1 : 0;
  state.showExpoQr = false;
  state.requiredRooms = isExpoVenue ? Math.min(180, v.zones.rooms + 70) : Math.min(140, v.zones.rooms + 30);

  const setup = state.expoEnabled ? state.expoSetupDays : 0;
  if (preferredDay && isVenueFreeForRange(v, preferredDay, state.durationDays, setup)) {
    state.selectedDay = preferredDay;
  } else {
    let found = null;
    for (let d = 10; d <= 31 - state.durationDays + 1; d++) {
      if (isVenueFreeForRange(v, d, state.durationDays, setup)) {
        found = d;
        break;
      }
    }
    state.selectedDay = found || getNextAvailableDay(v, 10) || 10;
    if (!isVenueFreeForRange(v, state.selectedDay, state.durationDays, setup)) {
      state.expoSetupDays = 0;
    }
  }

  // Select non-room, non-expo local services by default (Room Block & Expo have dedicated live engines)
  state.selectedAddonIds = new Set(
    v.addons
      .filter(a => a.vendorType === "catering_transfer" || (!state.expoEnabled && a.vendorType === "expo_av"))
      .map(a => a.id)
  );
  switchScreen("detail");
}

function setBookingDuration(days) {
  const v = getVenue(state.selectedVenueId);
  const setup = state.expoEnabled ? state.expoSetupDays : 0;
  if (!isVenueFreeForRange(v, state.selectedDay, days, setup)) {
    let found = null;
    for (let d = 1 + setup; d <= 32 - days; d++) {
      if (isVenueFreeForRange(v, d, days, setup)) {
        found = d;
        break;
      }
    }
    if (found) {
      state.selectedDay = found;
      showToast(`Ketma-ket ${days} bo‘sh kun: ${found}–${found + days - 1}-dekabr tanlandi`);
    } else {
      showToast(`Bu oyda ${days} kun + ${setup} montaj kuni ketma-ket bo‘sh emas`);
      return;
    }
  }
  state.durationDays = days;
  renderDetail();
}

function selectCalendarDay(day) {
  const v = getVenue(state.selectedVenueId);
  const setup = state.expoEnabled ? state.expoSetupDays : 0;
  if (!isVenueFreeForRange(v, day, state.durationDays, setup)) {
    const setupMsg = setup > 0 ? ` (+ ${setup} kun montaj)` : "";
    showToast(`${day}-dekabrdan boshlab ${state.durationDays} kun${setupMsg} bo‘sh emas`);
    return;
  }
  state.selectedDay = day;
  renderDetail();
}

function setRequiredRooms(val) {
  state.requiredRooms = Math.max(0, Math.min(500, parseInt(val, 10) || 0));
  renderDetail();
}

function stepRequiredRooms(delta) {
  setRequiredRooms(state.requiredRooms + delta);
}

function toggleExpoMode() {
  const v = getVenue(state.selectedVenueId);
  state.expoEnabled = !state.expoEnabled;
  if (state.expoEnabled) {
    if (state.expoStdBooths === 0 && state.expoVipBooths === 0) {
      state.expoStdBooths = 16;
      state.expoVipBooths = 4;
    }
    state.expoSetupDays = isVenueFreeForRange(v, state.selectedDay, state.durationDays, 1) ? 1 : 0;
  } else {
    state.expoSetupDays = 0;
    state.showExpoQr = false;
  }
  renderDetail();
}

function stepExpoBooths(type, delta) {
  if (type === "std") {
    state.expoStdBooths = Math.max(0, Math.min(160, state.expoStdBooths + delta));
  } else {
    state.expoVipBooths = Math.max(0, Math.min(60, state.expoVipBooths + delta));
  }
  renderDetail();
}

function setExpoSetupDays(days) {
  const v = getVenue(state.selectedVenueId);
  if (!isVenueFreeForRange(v, state.selectedDay, state.durationDays, days)) {
    // Try shifting start day right to accommodate setup days cleanly
    let found = null;
    for (let d = Math.max(1 + days, state.selectedDay); d <= 32 - state.durationDays; d++) {
      if (isVenueFreeForRange(v, d, state.durationDays, days)) {
        found = d;
        break;
      }
    }
    if (found) {
      state.selectedDay = found;
      showToast(`${days} kunlik montaj uchun sana ${found}-dekabrga surildi`);
    } else {
      showToast(`Tanlangan sanadan oldin ${days} ta bo‘sh montaj kuni topilmadi`);
      return;
    }
  }
  state.expoSetupDays = days;
  renderDetail();
}

function toggleExpoQr() {
  state.showExpoQr = !state.showExpoQr;
  renderDetail();
}

function renderDetail() {
  const v = getVenue(state.selectedVenueId);
  const dur = state.durationDays;
  const setup = state.expoEnabled ? state.expoSetupDays : 0;
  const selectedRange = [];
  for (let i = 0; i < dur; i++) selectedRange.push(state.selectedDay + i);
  const setupRange = [];
  for (let i = 1; i <= setup; i++) setupRange.push(state.selectedDay - i);

  const rangeText =
    dur === 1
      ? `${state.selectedDay}-dekabr, 2026 (1 kun)`
      : `${state.selectedDay}–${state.selectedDay + dur - 1}-dekabr, 2026 (${dur} kun)`;

  const rb = computeSplitRoomBlock(v, state.requiredRooms, dur);
  const expo = state.expoEnabled
    ? computeExpoQuote(v, state.expoStdBooths, state.expoVipBooths, state.expoSetupDays)
    : null;
  const supportsExpo = v.formats.includes("Ko‘rgazma & Ekspo");

  const segColors = ["#C64320", "#C98216", "#15803D"];
  const roomBarHtml = rb.allocations.length
    ? `<div class="room-bar">${rb.allocations
        .map((a, idx) => {
          const pct = Math.max(4, Math.round((a.rooms / Math.max(1, rb.requiredRooms)) * 100));
          return `<div class="room-bar-seg" style="width:${pct}%;background:${segColors[idx % segColors.length]};" title="${a.name}: ${a.rooms} xona"></div>`;
        })
        .join("")}</div>`
    : "";

  const roomAllocRowsHtml = rb.allocations
    .map(
      (a, idx) => `
      <div class="room-alloc-row">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
          <span class="room-alloc-dot" style="background:${segColors[idx % segColors.length]};"></span>
          <div>
            <div style="font-weight:600;color:var(--ink-primary);">${a.name}</div>
            <div class="mono" style="font-size:11px;color:var(--ink-secondary);">${
              a.distanceKm === 0 ? "Asosiy majmua · 0.0 km" : `Qo‘shni hamkor · ${a.distanceKm} km`
            } · ${formatUZS(a.pricePerRoomNight)} / tun</div>
          </div>
        </div>
        <div style="text-align:right;white-space:nowrap;">
          <strong class="mono">${a.rooms} xona</strong>
          <div class="tnum" style="font-size:11.5px;color:var(--ink-secondary);">${formatUZS(a.subtotal)}</div>
        </div>
      </div>`
    )
    .join("");

  // Architectural mini booth floorplan cells (capped visually at 48 cells with +N label if huge)
  let floorplanHtml = "";
  if (expo) {
    const vipVis = Math.min(expo.vip, 12);
    const stdVis = Math.min(expo.std, 36);
    const hiddenCount = expo.vip - vipVis + (expo.std - stdVis);
    let cells = "";
    for (let i = 1; i <= vipVis; i++) cells += `<span class="booth-cell vip">V${i}</span>`;
    for (let i = 1; i <= stdVis; i++) cells += `<span class="booth-cell">S${i}</span>`;
    if (hiddenCount > 0) cells += `<span class="badge badge-sand mono">+${hiddenCount} ta</span>`;
    if (!cells) cells = `<span style="font-size:12px;color:var(--ink-muted);">Stend sonini qo‘shing — pavilon sxemasi avtomatik chiziladi</span>`;

    floorplanHtml = `
      <div class="booth-floorplan">
        <div class="booth-floorplan-head">
          <span><strong>Pavilon sxemasi (${v.zones.expoSqm} m²)</strong> · VIP (6×3m) &amp; Standart (3×3m)</span>
          <span class="mono">${expo.std + expo.vip} ta stend</span>
        </div>
        <div class="booth-grid">${cells}</div>
      </div>`;
  }

  const weekDays = ["Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"];
  let calCells = weekDays.map(w => `<div class="cal-head">${w}</div>`).join("");
  calCells += `<div class="cal-day empty"></div>`;

  for (let d = 1; d <= 31; d++) {
    let cls = "free";
    let label = "Bo‘sh";
    if (v.bookedDays.includes(d)) {
      cls = "booked";
      label = "Band";
    } else if (v.pendingDays.includes(d)) {
      cls = "pending";
      label = "Kutilmoqda";
    }
    if (selectedRange.includes(d) && cls === "free") cls += " selected";
    else if (setupRange.includes(d) && cls === "free") {
      cls += " setup";
      label = "Montaj kuni";
    }
    calCells += `<button type="button" class="cal-day ${cls} tnum" title="${d}-dekabr: ${label}" onclick="selectCalendarDay(${d})">${d}</button>`;
  }

  const hallTotal = v.pricePerDay * dur;
  const estSubtotal = hallTotal + rb.totalCost + (expo ? expo.totalExpoCost : 0);
  const canProceed = (!expo || expo.isValid) && rb.shortage === 0;

  document.getElementById("detail-content").innerHTML = `
    <div class="card">
      <div class="venue-visual" style="height:200px;border-radius:14px;corner-shape:superellipse(1.55);margin-bottom:16px;border:1px solid var(--hairline);">
        ${buildVenueIllustration(v)}
        <div class="venue-badges">
          <span class="badge badge-sand">${v.city} · ${v.archLabel}</span>
          <span class="badge badge-emerald">${ICONS.shieldCheck} Didox &amp; E-IMZO Hamkor</span>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;">
        <div>
          <h1 style="font-family:var(--font-display);font-size:20px;line-height:1.25;">${v.name}</h1>
          <p style="color:var(--ink-secondary);margin-top:5px;font-size:13px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            ${ICONS.mapPin} <span>${v.address}</span>
            <span class="meta-divider" aria-hidden="true"></span>
            <span class="mono" style="font-size:12px;">${v.powerKw.replace("•", "·")}</span>
          </p>
        </div>
        <div style="text-align:right;">
          <div style="font-size:20px;font-weight:700;" class="tnum">${formatUZS(v.pricePerDay)}</div>
          <div style="font-size:12px;color:var(--ink-secondary);">1 kunlik zal ijarasi (QQSsiz)</div>
        </div>
      </div>

      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px;">
        ${v.formats.map(f => `<span class="badge badge-terracotta">${f}</span>`).join("")}
      </div>

      <h3 style="font-size:14.5px;margin-top:18px;">Maydon va turar joy quvvati</h3>
      <div class="zones-bar">
        <div class="zone-tile"><span class="spec-datum" style="font-size:12px;color:var(--ink-secondary);">${ICONS.users} Konferensiya</span><strong class="tnum">${v.zones.conference}</strong></div>
        <div class="zone-tile"><span class="spec-datum" style="font-size:12px;color:var(--ink-secondary);">${ICONS.maximize} Ekspo</span><strong class="tnum">${formatInt(v.zones.expoSqm)} m²</strong></div>
        <div class="zone-tile"><span class="spec-datum" style="font-size:12px;color:var(--ink-secondary);">${ICONS.bed} Asosiy xona</span><strong class="tnum">${v.zones.rooms} xona</strong></div>
      </div>

      <!-- SPLIT ROOM BLOCK MODULE -->
      <div class="sub-module" id="split-room-module">
        <div class="sub-module-head">
          <div class="sub-module-title">${ICONS.bed} Split Room Block (Xonalar kvotasi · ${dur} tun)</div>
          <span class="badge ${rb.shortage > 0 ? "badge-crimson" : rb.isSplit ? "badge-gold" : "badge-emerald"} mono">
            ${
              rb.shortage > 0
                ? `${rb.shortage} xona yetmaydi`
                : rb.isSplit
                ? `${rb.allocations.length} ta mehmonxonadan yig‘ildi`
                : rb.requiredRooms === 0
                ? "Xona tanlanmadi"
                : "Asosiy mehmonxona yetarli"
            }
          </span>
        </div>

        <div class="stepper-row">
          <div class="stepper" aria-label="Kerakli xonalar soni">
            <button type="button" class="stepper-btn" onclick="stepRequiredRooms(-20)" aria-label="20 xona kamaytirish">−</button>
            <input class="stepper-input" id="detail-rooms-input" type="number" min="0" max="500" value="${state.requiredRooms}" onchange="setRequiredRooms(this.value)">
            <button type="button" class="stepper-btn" onclick="stepRequiredRooms(20)" aria-label="20 xona qo‘shish">+</button>
          </div>
          <div class="preset-strip">
            ${[0, 60, 120, 180, 220]
              .map(
                n =>
                  `<button type="button" class="preset-btn ${state.requiredRooms === n ? "active" : ""}" onclick="setRequiredRooms(${n})">${
                    n === 0 ? "Xonasiz" : `${n} xona`
                  }</button>`
              )
              .join("")}
          </div>
        </div>

        ${roomBarHtml}
        ${rb.allocations.length ? `<div class="room-alloc-list">${roomAllocRowsHtml}</div>` : ""}
        ${
          rb.shortage > 0
            ? `<div class="alert-inline crimson">${ICONS.alertCircle} Shahardagi jami hamkor kvota (${rb.coveredRooms} xona) yetmadi — ${rb.shortage} xona kam. Xona sonini kamaytiring yoki qo‘shni shaharni tanlang.</div>`
            : rb.isSplit
            ? `<div class="alert-inline emerald">${ICONS.shieldCheck} Asosiy ${v.zones.rooms} xonaga sig‘magan ${rb.requiredRooms - v.zones.rooms} xona atrofdagi ${rb.allocations.length - 1} ta hamkor mehmonxonadan avtomatik birlashtirildi.</div>`
            : ""
        }
      </div>

      <!-- EXPO SAAS MODULE (Booths, Walkable m2, kW Load, Setup Days, QR) -->
      ${
        supportsExpo
          ? `<div class="sub-module" id="expo-saas-module">
              <div class="sub-module-head">
                <div class="sub-module-title">${ICONS.grid} Ko‘rgazma Stend SaaS (Maydon &amp; kW nazorati)</div>
                <button type="button" class="btn ${state.expoEnabled ? "btn-primary" : "btn-secondary"} btn-sm" onclick="toggleExpoMode()">
                  ${state.expoEnabled ? `${ICONS.check} Ekspo faol` : `${ICONS.plus} Ekspo stendlarni qo‘shish`}
                </button>
              </div>
              ${
                state.expoEnabled && expo
                  ? `
                  <div class="expo-grid-controls">
                    <div class="expo-control-box">
                      <div class="field-label" style="margin-bottom:6px;">Standart stend (3×3m · 1.2 kW)</div>
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                        <div class="stepper">
                          <button type="button" class="stepper-btn" onclick="stepExpoBooths('std', -4)">−</button>
                          <input class="stepper-input" type="number" min="0" max="160" value="${expo.std}" onchange="state.expoStdBooths=Math.max(0,parseInt(this.value,10)||0); renderDetail();">
                          <button type="button" class="stepper-btn" onclick="stepExpoBooths('std', 4)">+</button>
                        </div>
                        <span class="mono" style="font-size:11.5px;color:var(--ink-secondary);">450K / dona</span>
                      </div>
                    </div>
                    <div class="expo-control-box">
                      <div class="field-label" style="margin-bottom:6px;">VIP stend (6×3m · 2.5 kW)</div>
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                        <div class="stepper">
                          <button type="button" class="stepper-btn" onclick="stepExpoBooths('vip', -2)">−</button>
                          <input class="stepper-input" type="number" min="0" max="60" value="${expo.vip}" onchange="state.expoVipBooths=Math.max(0,parseInt(this.value,10)||0); renderDetail();">
                          <button type="button" class="stepper-btn" onclick="stepExpoBooths('vip', 2)">+</button>
                        </div>
                        <span class="mono" style="font-size:11.5px;color:var(--ink-secondary);">950K / dona</span>
                      </div>
                    </div>
                  </div>

                  <div class="field-label" style="margin-bottom:5px;">Montaj kunlari (tadbirdan oldingi kunlar · zal narxining 50%)</div>
                  <div class="duration-bar" style="margin-bottom:0;">
                    <button type="button" class="duration-btn ${expo.setup === 0 ? "active" : ""}" onclick="setExpoSetupDays(0)">Montajsiz (0 kun)</button>
                    <button type="button" class="duration-btn ${expo.setup === 1 ? "active" : ""}" onclick="setExpoSetupDays(1)">+1 kun montaj</button>
                    <button type="button" class="duration-btn ${expo.setup === 2 ? "active" : ""}" onclick="setExpoSetupDays(2)">+2 kun montaj</button>
                  </div>

                  <div class="meter-grid">
                    <div class="meter-block">
                      <div class="meter-head">
                        <span style="color:var(--ink-secondary);">Maydon (1.45× yo‘lak)</span>
                        <strong class="mono" style="color:${expo.sqmValid ? "var(--ink-primary)" : "var(--crimson)"};">${formatInt(expo.usedSqm)} / ${formatInt(expo.maxSqm)} m²</strong>
                      </div>
                      <div class="meter-track">
                        <div class="meter-fill ${!expo.sqmValid ? "overload" : expo.sqmPct > 85 ? "warn" : ""}" style="width:${expo.sqmPct}%;"></div>
                      </div>
                    </div>
                    <div class="meter-block">
                      <div class="meter-head">
                        <span style="color:var(--ink-secondary);">${ICONS.zap} Elektr yuklamasi</span>
                        <strong class="mono" style="color:${expo.kwValid ? "var(--ink-primary)" : "var(--crimson)"};">${expo.usedKw} / ${expo.maxKw} kW</strong>
                      </div>
                      <div class="meter-track">
                        <div class="meter-fill ${!expo.kwValid ? "overload" : expo.kwPct > 85 ? "warn" : ""}" style="width:${expo.kwPct}%;"></div>
                      </div>
                    </div>
                  </div>

                  ${
                    !expo.isValid
                      ? `<div class="alert-inline crimson">${ICONS.alertCircle} Limit oshib ketdi: ${
                          !expo.sqmValid ? `Maydon ${expo.usedSqm} m² > ${expo.maxSqm} m²` : ""
                        } ${!expo.kwValid ? `Elektr ${expo.usedKw} kW > ${expo.maxKw} kW` : ""}. Stend sonini kamaytiring.</div>`
                      : ""
                  }

                  ${floorplanHtml}

                  <div style="margin-top:10px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                    <span class="tnum" style="font-size:12.5px;color:var(--ink-secondary);">
                      Ekspo jami (stend + montaj): <strong style="color:var(--ink-primary);">${formatUZS(expo.totalExpoCost)}</strong>
                    </span>
                    <button type="button" class="btn btn-secondary btn-sm" onclick="toggleExpoQr()">
                      ${ICONS.qr} ${state.showExpoQr ? "QR ni yopish" : "Eksponentlar QR havolasi"}
                    </button>
                  </div>

                  ${
                    state.showExpoQr
                      ? `<div class="qr-inline-box">
                          <svg viewBox="0 0 60 60" width="58" height="58" style="flex-shrink:0;">
                            <rect width="60" height="60" fill="#FFF"/>
                            <rect x="4" y="4" width="16" height="16" fill="none" stroke="#2D140E" stroke-width="3"/>
                            <rect x="9" y="9" width="6" height="6" fill="#2D140E"/>
                            <rect x="40" y="4" width="16" height="16" fill="none" stroke="#2D140E" stroke-width="3"/>
                            <rect x="45" y="9" width="6" height="6" fill="#2D140E"/>
                            <rect x="4" y="40" width="16" height="16" fill="none" stroke="#2D140E" stroke-width="3"/>
                            <rect x="9" y="45" width="6" height="6" fill="#2D140E"/>
                            <path d="M26 8h8v8h-8zM26 24h10v6H26zM8 26h10v6H8zM24 38h12v8H24zM42 26h14v10H42zM40 42h16v14H40z" fill="#2D140E"/>
                          </svg>
                          <div style="font-size:12px;line-height:1.45;">
                            <strong>Eksponentlar onlayn ro‘yxatga olish portali</strong>
                            <div class="mono" style="color:var(--accent-brand);margin-top:2px;">karvon.uz/expo/${v.id}-${state.selectedDay}dek</div>
                            <div style="color:var(--ink-secondary);margin-top:2px;">${expo.std + expo.vip} ta stend uchun avtomatik badj va kirish QR kodi shakllanadi.</div>
                          </div>
                        </div>`
                      : ""
                  }`
                  : `<div style="font-size:12.5px;color:var(--ink-secondary);">Ko‘rgazma o‘tkazmoqchi bo‘lsangiz yoqing: stendlar (3×3m, 6×3m), yo‘lak maydoni (m²), elektr yuklamasi (kW) va montaj kunlari avtomatik hisoblanadi.</div>`
              }
            </div>`
          : ""
      }

      <h3 style="font-size:14.5px;margin-top:18px;">MICE texnik pasporti</h3>
      <div class="spec-grid">
        <div class="spec-box"><div class="spec-box-label">Zal &amp; Ekspo</div><div class="spec-box-val">${v.specs.hallSize}</div></div>
        <div class="spec-box"><div class="spec-box-label">LED Ekran</div><div class="spec-box-val">${v.specs.led}</div></div>
        <div class="spec-box"><div class="spec-box-label">Sinxron tarjima</div><div class="spec-box-val">${v.specs.translation}</div></div>
        <div class="spec-box"><div class="spec-box-label">Xona fondi</div><div class="spec-box-val">${v.specs.rooms}</div></div>
        <div class="spec-box"><div class="spec-box-label">Keytering &amp; Banket</div><div class="spec-box-val">${v.specs.catering}</div></div>
        <div class="spec-box"><div class="spec-box-label">Tarmoq &amp; Elektr</div><div class="spec-box-val mono" style="font-size:12px;">${v.specs.connectivity}</div></div>
      </div>
    </div>

    <div class="card sticky-card">
      <div class="map-header">
        <div class="map-header-title-group">
          <h3>Real-time Kalendar</h3>
          <span class="map-subtitle">Dekabr 2026</span>
        </div>
        <span class="badge badge-terracotta tnum">${ICONS.calendar} ${rangeText}</span>
      </div>

      <div class="field-label" style="margin-bottom:5px;">Tadbir davomiyligi</div>
      <div class="duration-bar" role="group" aria-label="Tadbir davomiyligi">
        <button type="button" class="duration-btn ${dur === 1 ? "active" : ""}" onclick="setBookingDuration(1)">1 kun (Forum)</button>
        <button type="button" class="duration-btn ${dur === 2 ? "active" : ""}" onclick="setBookingDuration(2)">2 kun (Ekspo)</button>
        <button type="button" class="duration-btn ${dur === 3 ? "active" : ""}" onclick="setBookingDuration(3)">3 kun (Sammit)</button>
      </div>

      <div class="calendar-legend">
        <span class="legend-item"><span class="dot" style="background:var(--emerald)"></span>Bo‘sh</span>
        ${setup > 0 ? `<span class="legend-item"><span class="dot" style="background:var(--gold-soft);border:1.5px dashed var(--gold);"></span>Montaj (M)</span>` : ""}
        <span class="legend-item"><span class="dot" style="background:var(--gold)"></span>Kutilmoqda</span>
        <span class="legend-item"><span class="dot" style="background:var(--crimson)"></span>Band</span>
      </div>

      <div class="calendar-grid">${calCells}</div>

      <div style="margin-top:16px;padding:14px;background:var(--bg-track);border-radius:14px;corner-shape:superellipse(1.55);border:1px solid var(--hairline);">
        <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:5px;">
          <span style="color:var(--ink-secondary);">Zal (${dur} kun):</span>
          <strong class="tnum">${formatUZS(hallTotal)}</strong>
        </div>
        ${
          rb.requiredRooms > 0
            ? `<div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:5px;">
                 <span style="color:var(--ink-secondary);">Xona bloki (${rb.requiredRooms} xona · ${dur} tun):</span>
                 <strong class="tnum">${formatUZS(rb.totalCost)}</strong>
               </div>`
            : ""
        }
        ${
          expo && expo.totalExpoCost > 0
            ? `<div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:5px;">
                 <span style="color:var(--ink-secondary);">Ekspo (${expo.std + expo.vip} stend${expo.setup ? ` + ${expo.setup}k montaj` : ""}):</span>
                 <strong class="tnum">${formatUZS(expo.totalExpoCost)}</strong>
               </div>`
            : ""
        }
        <div style="display:flex;justify-content:space-between;font-size:13.5px;padding-top:7px;margin-top:6px;border-top:1px solid var(--hairline-strong);">
          <span style="font-weight:600;">Dastlabki summa (QQSsiz):</span>
          <strong class="tnum">${formatUZS(estSubtotal)}</strong>
        </div>
      </div>

      <button type="button" class="btn btn-primary" style="width:100%;margin-top:14px;" ${canProceed ? "" : "disabled"} onclick="switchScreen('bundle')">
        All-in-One Paket &amp; Shartnomaga o‘tish ${ICONS.arrowRight}
      </button>
    </div>
  `;
}

// =========================================================
// SCREEN 3: AI BRIEF PARSER + MULTI-CITY CORPORATE ROUTE
// =========================================================
const BRIEF_SAMPLES = {
  tashkent_caex:
    "15-dekabrdan Toshkentda CAEx da 500 kishilik xalqaro ekspo va forum, 2 kun, 240 ta xona, 35 ta stend, transfer va kofe-breyk kerak",
  fergana_expo:
    "16-dekabrdan Farg‘onada 300 kishilik ekspo va forum, 2 kun, 180 ta xona, 20 ta stend, transfer va kofe-breyk kerak",
  silkroad:
    "10-dekabrdan Toshkent, Samarqand, Buxoro va Xivada 180 delegat uchun 4 shaharlik biznes-forum va 110 ta xona",
  retreat:
    "14-dekabrdan Amirsoy va Zominda 120 xodim uchun korporativ retret, 2 kun va 85 ta xona"
};

const REGION_KEYWORDS = [
  ["toshkent", ["amirsoy", "chorvoq", "charvak", "bo‘stonliq", "bo'stonliq", "bostonliq", "toshkent viloyat", "tashkent region", "ташкентская область", "chimyon", "чимган"]],
  ["toshkent_city", ["caex", "tashkent city", "uzexpocentre", "o‘zekspomarkaz", "toshkent shah", "toshkent", "tashkent", "ташкент"]],
  ["fargona", ["farg‘ona", "farg'ona", "fargona", "fergana", "ферган", "qo‘qon", "qo'qon", "qoqon", "kokand"]],
  ["samarqand", ["samarqand", "samarkand", "самарканд"]],
  ["buxoro", ["buxoro", "bukhara", "бухар"]],
  ["xorazm", ["xiva", "khiva", "xorazm", "khorezm", "urganch", "хива", "хорезм"]],
  ["navoiy", ["navoiy", "navoi", "навои", "zarafshon"]],
  ["namangan", ["namangan", "наманган"]],
  ["andijon", ["andijon", "andijan", "андижан"]],
  ["jizzax", ["zomin", "zaamin", "jizzax", "jizzakh", "джизак", "заамин"]],
  ["qashqadaryo", ["qarshi", "qashqadaryo", "karshi", "карши", "shahrisabz"]],
  ["surxondaryo", ["termiz", "termez", "surxondaryo", "термез"]],
  ["qoraqalpogiston", ["nukus", "qoraqalpog", "karakalpak", "нукус"]],
  ["sirdaryo", ["guliston", "sirdaryo", "гулистан", "сырдар"]]
];

function parseBriefText(rawText) {
  const txt = (rawText || "").toLowerCase();
  // Strip explicit Tashkent Region phrases when matching Tashkent City so they stay distinct
  const txtForCity = txt.replace(/toshkent viloyat[a-z‘’']*|tashkent region|ташкентск[а-я]+\s+област[а-я]*/gi, " ");

  // Extract regions in order of appearance
  const foundWithIdx = [];
  for (const [key, variants] of REGION_KEYWORDS) {
    const hay = key === "toshkent_city" ? txtForCity : txt;
    let bestPos = Infinity;
    for (const kw of variants) {
      const idx = hay.indexOf(kw);
      if (idx !== -1 && idx < bestPos) bestPos = idx;
    }
    if (bestPos !== Infinity) foundWithIdx.push({ key, pos: bestPos });
  }
  foundWithIdx.sort((a, b) => a.pos - b.pos);
  const regions = foundWithIdx.length ? foundWithIdx.map(x => x.key) : ["toshkent_city", "samarqand"];

  let preferredVenueId = null;
  if (/caex/.test(txt)) preferredVenueId = "v-tsh-1";
  else if (/tashkent city|hilton|congress hall/.test(txt)) preferredVenueId = "v-tsh-2";

  // Start day
  const dayMatch = txt.match(/(\d{1,2})\s*[-–]?\s*(dekabr|dek|декабр|dec)/i);
  const startDay = dayMatch ? Math.max(1, Math.min(26, parseInt(dayMatch[1], 10))) : 15;

  // Duration
  const durMatch = txt.match(/(\d)\s*(kun|день|дня|дней|day)/i);
  const durationDays = durMatch ? Math.max(1, Math.min(3, parseInt(durMatch[1], 10))) : 1;

  // Delegates
  const delMatch = txt.match(/(\d{2,4})\s*(kishilik|kishi|delegat|odam|xodim|человек|участник|delegates)/i);
  const delegates = delMatch ? Math.max(20, Math.min(2500, parseInt(delMatch[1], 10))) : 150;

  // Rooms
  const roomMatch = txt.match(/(\d{2,3})\s*(ta\s*)?(xona|номер|room)/i);
  const roomsNeeded = roomMatch ? Math.max(0, Math.min(500, parseInt(roomMatch[1], 10))) : Math.round(delegates * 0.6);

  // Expo booths
  const stdMatch = txt.match(/(\d{1,3})\s*(ta\s*)?(standart\s*)?(stend|стенд|booth)/i);
  const vipMatch = txt.match(/(\d{1,2})\s*(ta\s*)?vip/i);
  const stdBooths = stdMatch ? parseInt(stdMatch[1], 10) : 0;
  const vipBooths = vipMatch ? parseInt(vipMatch[1], 10) : 0;

  let eventFormat = "Konferensiya & Forum";
  if (/ekspo|expo|stend|ko‘rgazma|ko'rgazma|выставк|caex/.test(txt) || stdBooths > 0) {
    eventFormat = "Ko‘rgazma & Ekspo";
  } else if (/retret|retreat|zomin|amirsoy|chorvoq|timbilding|sayohat|отдых/.test(txt)) {
    eventFormat = "Korporativ Sayohat & Retret";
  }

  return {
    regions,
    preferredVenueId,
    startDay,
    durationDays,
    delegates,
    roomsNeeded,
    eventFormat,
    stdBooths,
    vipBooths,
    needsTransfer: /transfer|avtobus|sprinter|трансфер/.test(txt),
    needsCatering: /kofe|breyk|tushlik|ovqat|keytering|кейтеринг/.test(txt),
    needsTranslation: /tarjima|sinxron|перевод/.test(txt)
  };
}

function applyBriefSample(key) {
  const input = document.getElementById("ai-brief-input");
  if (input && BRIEF_SAMPLES[key]) {
    input.value = BRIEF_SAMPLES[key];
    runBriefParser();
  }
}

function runBriefParser() {
  const raw = document.getElementById("ai-brief-input")?.value || "";
  if (!raw.trim()) {
    showToast("Iltimos, tadbir so‘rovini kiriting");
    return;
  }
  const parsed = parseBriefText(raw);
  state.aiParsedBrief = parsed;
  state.aiSelectedRegions = new Set(parsed.regions);

  const fmtEl = document.getElementById("ai-event-type");
  const durEl = document.getElementById("ai-duration-days");
  const delEl = document.getElementById("ai-delegates");
  const roomEl = document.getElementById("ai-rooms-needed");
  const dayEl = document.getElementById("ai-start-day");
  const capEl = document.getElementById("ai-min-cap");

  if (fmtEl) fmtEl.value = parsed.eventFormat;
  if (durEl) durEl.value = String(parsed.durationDays);
  if (delEl) delEl.value = String(parsed.delegates);
  if (roomEl) roomEl.value = String(parsed.roomsNeeded);
  if (dayEl) dayEl.value = String(parsed.startDay);
  if (capEl) capEl.value = parsed.delegates >= 700 ? "700" : parsed.delegates >= 400 ? "400" : "280";

  renderRegionChips();
  renderParsedStrip(parsed);
  generateAIRoute();
  showToast(`Brief tahlil qilindi: ${parsed.regions.map(r => DATA.regions[r].name).join(" → ")}`);
}

function renderParsedStrip(parsed) {
  const strip = document.getElementById("parsed-brief-strip");
  if (!strip || !parsed) return;
  strip.style.display = "flex";
  const cityNames = parsed.regions.map(r => DATA.regions[r].name).join(" → ");
  strip.innerHTML = `
    <div class="parsed-tags">
      <span style="font-weight:600;color:var(--ink-secondary);">Ajratilgan parametrlar:</span>
      <span class="badge badge-terracotta">${cityNames}</span>
      <span class="badge badge-sand mono">${parsed.startDay}-dek · ${parsed.durationDays} kun</span>
      <span class="badge badge-sand mono">${parsed.delegates} delegat</span>
      <span class="badge badge-sand mono">${parsed.roomsNeeded} xona</span>
      ${parsed.stdBooths > 0 ? `<span class="badge badge-gold mono">${parsed.stdBooths} ta 3×3m stend</span>` : ""}
    </div>
    <span class="mono" style="font-size:11px;color:var(--emerald);font-weight:600;">JSON → SQL Baza (0 narx xatosi)</span>
  `;
}

function generateAIRoute() {
  const chosenFormat = document.getElementById("ai-event-type")?.value || "Konferensiya & Forum";
  const minCap = parseInt(document.getElementById("ai-min-cap")?.value, 10) || 280;
  const dur = parseInt(document.getElementById("ai-duration-days")?.value, 10) || 1;
  const delegates = Math.max(20, parseInt(document.getElementById("ai-delegates")?.value, 10) || 120);
  const roomsNeeded = Math.max(0, parseInt(document.getElementById("ai-rooms-needed")?.value, 10) || 0);
  let currentDay = Math.max(1, Math.min(26, parseInt(document.getElementById("ai-start-day")?.value, 10) || 16));

  const remaining = Array.from(state.aiSelectedRegions);
  if (!remaining.length) remaining.push("toshkent_city");

  let curKey = "toshkent_city";
  const orderedKeys = [];
  while (remaining.length > 0) {
    remaining.sort((a, b) => distanceKm(curKey, a) - distanceKm(curKey, b));
    const next = remaining.shift();
    orderedKeys.push(next);
    curKey = next;
  }

  let prevKey = "toshkent_city";
  let totalKm = 0;
  let totalSubtotal = 0;
  const stops = [];
  const isSingleCity = orderedKeys.length === 1;
  const stdBooths = state.aiParsedBrief?.stdBooths || (chosenFormat === "Ko‘rgazma & Ekspo" ? 20 : 0);
  const vipBooths = state.aiParsedBrief?.vipBooths || 0;
  const prefId = state.aiParsedBrief?.preferredVenueId || null;

  orderedKeys.forEach((rKey, idx) => {
    const legKm = prevKey === rKey ? 0 : distanceKm(prevKey, rKey);
    totalKm += legKm;

    const venue =
      (prefId && DATA.venues.find(v => v.id === prefId && v.regionKey === rKey)) ||
      DATA.venues.find(v => v.regionKey === rKey && v.formats.includes(chosenFormat) && v.capacity >= minCap) ||
      DATA.venues.find(v => v.regionKey === rKey && v.capacity >= minCap) ||
      DATA.venues.find(v => v.regionKey === rKey);

    const stopDur = isSingleCity ? dur : 1;
    const setupDays = isSingleCity && chosenFormat === "Ko‘rgazma & Ekspo" ? 1 : 0;

    let day = currentDay;
    while (day <= 31 - stopDur + 1 && !isVenueFreeForRange(venue, day, stopDur, setupDays)) {
      day++;
    }
    if (day > 31 - stopDur + 1) day = getNextAvailableDay(venue, 10) || 16;
    currentDay = day + stopDur + 1;

    const hallCost = venue.pricePerDay * stopDur;
    const roomBlock = computeSplitRoomBlock(venue, roomsNeeded, stopDur);
    const expoQuote =
      isSingleCity && (chosenFormat === "Ko‘rgazma & Ekspo" || stdBooths > 0)
        ? computeExpoQuote(venue, stdBooths, vipBooths, setupDays)
        : null;
    const serviceAddons = venue.addons.filter(a => a.vendorType === "catering_transfer");
    const serviceSum = serviceAddons.reduce((s, a) => s + a.price * stopDur, 0);

    const stopTotal = hallCost + roomBlock.totalCost + (expoQuote ? expoQuote.totalExpoCost : 0) + serviceSum;
    totalSubtotal += stopTotal;

    stops.push({
      step: idx + 1,
      fromName: DATA.regions[prevKey].name,
      sameOrigin: prevKey === rKey,
      regionKey: rKey,
      legKm,
      travelHours: legKm === 0 ? 0 : Math.max(1.2, +(legKm / 78).toFixed(1)),
      day,
      durationDays: stopDur,
      setupDays,
      chosenFormat,
      delegates,
      roomsNeeded,
      roomBlock,
      expoQuote,
      stopTotal,
      venue
    });
    prevKey = rKey;
  });

  state.aiGeneratedStops = stops;
  renderAIRouteResults(stops, totalKm, totalSubtotal, chosenFormat, delegates);
}

function renderAIRouteScreen() {
  if (!state.aiParsedBrief) {
    runBriefParser();
  } else {
    generateAIRoute();
  }
}

function renderAIRouteResults(stops, totalKm, fullTourSubtotal, chosenFormat, delegates) {
  const first = stops[0];
  const last = stops[stops.length - 1];
  const endDay = last.day + last.durationDays - 1;
  const dateSpan = first.day === endDay ? `${first.day}-dekabr` : `${first.day}–${endDay}-dekabr`;
  const totalNights = stops.reduce((acc, st) => acc + st.durationDays, 0);
  const delegateNights = totalNights * delegates;
  const fullTourWithVat = Math.round(fullTourSubtotal * 1.12);

  document.getElementById("ai-impact-banner").innerHTML = `
    <div class="impact-card emerald">
      <div class="impact-label">Turizm ta’siri (Tunashlar)</div>
      <div class="impact-val tnum">${formatInt(delegateNights)} delegat-kecha</div>
    </div>
    <div class="impact-card gold">
      <div class="impact-label">${stops.length === 1 ? "Sana & Logistika" : "Marshrut & Masofa"}</div>
      <div class="impact-val tnum">${dateSpan} · ${totalKm === 0 ? "Shahar ichida" : `${formatInt(totalKm)} km`}</div>
    </div>
    <div class="impact-card">
      <div class="impact-label">To‘liq smeta (12% QQS bilan)</div>
      <div class="impact-val tnum">${formatUZS(fullTourWithVat)}</div>
    </div>
  `;

  document.getElementById("ai-route-status").textContent = `${chosenFormat} · ${stops.length} ta hudud`;

  const svg = document.getElementById("ai-map-svg");
  const tash = DATA.regions.toshkent_city;
  const routeRegSet = new Set(stops.map(s => s.regionKey));
  const pathPoints = stops[0]?.regionKey === "toshkent_city"
    ? stops.map(s => DATA.regions[s.regionKey])
    : [tash, ...stops.map(s => DATA.regions[s.regionKey])];
  let segments = "";
  for (let i = 0; i < pathPoints.length - 1; i++) {
    const a = pathPoints[i];
    const b = pathPoints[i + 1];
    segments += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#D94E28" stroke-width="3" stroke-dasharray="7 5" stroke-linecap="round"/>`;
  }

  const stopMarkers = stops
    .map(st => {
      const reg = DATA.regions[st.regionKey];
      const badgeY = (reg.ly || 18) < 0 ? -36 : 18;
      return `
      <g transform="translate(${reg.x}, ${reg.y})">
        <rect x="-13" y="-13" width="26" height="26" rx="7" fill="#FEF5E7" stroke="#C98216" stroke-width="2.2"/>
        <text x="0" y="4.5" text-anchor="middle" fill="#8A5608" font-size="11.5" font-weight="600" font-family="IBM Plex Mono, monospace">${st.step}</text>
        <rect x="-58" y="${badgeY}" width="116" height="20" rx="6" fill="#FFFFFF" stroke="#E6DDD0"/>
        <text x="0" y="${badgeY + 13.5}" text-anchor="middle" fill="#2D140E" font-size="9.5" font-weight="600" font-family="IBM Plex Sans, sans-serif">${reg.name} (${st.day}-dek)</text>
      </g>`;
    })
    .join("");

  const routeRegionShapes = (DATA.regionPolygons || [])
    .map(rp => {
      const inRoute = routeRegSet.has(rp.regionKey);
      const fill = inRoute ? "#FEF5E7" : rp.regionKey === "toshkent_city" ? "#E8DFD1" : "#F2ECE1";
      const stroke = inRoute ? "#C98216" : "#C9B8A3";
      return `<path d="${rp.d}" fill="${fill}" stroke="${stroke}" stroke-width="1.2" stroke-linejoin="round"/>`;
    })
    .join("");

  const startMarker = !routeRegSet.has("toshkent_city")
    ? `<g transform="translate(${tash.x}, ${tash.y})">
         <circle cx="0" cy="0" r="8.5" fill="#2D140E" stroke="#FFFFFF" stroke-width="2.4"/>
         <text x="0" y="-14" text-anchor="middle" fill="#2D140E" font-size="11" font-weight="600" font-family="IBM Plex Sans, sans-serif" style="paint-order:stroke;stroke:#FAF7F2;stroke-width:3.5px;">Start: Toshkent</text>
       </g>`
    : "";

  svg.innerHTML = `
    <g>${routeRegionShapes}</g>
    ${segments}
    ${startMarker}
    ${stopMarkers}
  `;

  document.getElementById("ai-route-stops").innerHTML = stops
    .map(st => {
      const splitNote = st.roomBlock.isSplit
        ? `<div style="margin-top:6px;font-size:12px;color:var(--gold-text);background:var(--gold-soft);padding:6px 9px;border-radius:8px;display:inline-flex;align-items:center;gap:6px;">
             ${ICONS.bed} <strong>Split Room Block:</strong> ${st.roomBlock.allocations.map(a => `${a.rooms} xona`).join(" + ")} = ${st.roomBlock.coveredRooms} xona (${st.roomBlock.allocations.length} mehmonxona)
           </div>`
        : "";
      const expoNote = st.expoQuote
        ? `<div style="margin-top:6px;margin-left:6px;font-size:12px;color:var(--emerald);background:var(--emerald-soft);padding:6px 9px;border-radius:8px;display:inline-flex;align-items:center;gap:6px;">
             ${ICONS.zap} <strong>Ekspo:</strong> ${st.expoQuote.std + st.expoQuote.vip} stend · ${st.expoQuote.usedSqm}/${st.expoQuote.maxSqm} m² · ${st.expoQuote.usedKw}/${st.expoQuote.maxKw} kW
           </div>`
        : "";
      const legMetaHtml = st.sameOrigin
        ? `<span>${st.venue.city}</span> <span class="mono" style="color:var(--ink-secondary);font-weight:500;">(Shahar ichida · Boshlanish)</span>`
        : `<span>${st.fromName} → ${st.venue.city}</span> <span class="mono" style="color:var(--ink-secondary);font-weight:500;">(${st.legKm} km · ~${st.travelHours} soat)</span>`;

      return `
      <div class="stop-card">
        <div class="stop-num">${st.step}</div>
        <div>
          <div style="font-size:11.5px;font-weight:600;color:var(--accent-brand);display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
            ${ICONS.mapPin}
            ${legMetaHtml}
          </div>
          <div style="font-weight:600;font-size:14.5px;margin-top:3px;">${st.venue.name}</div>
          <div style="font-size:12px;color:var(--ink-secondary);margin-top:4px;display:flex;gap:12px;flex-wrap:wrap;" class="tnum">
            <span class="spec-datum">${ICONS.calendar} <strong style="color:var(--ink-primary);">${
              st.durationDays === 1 ? `${st.day}-dekabr` : `${st.day}–${st.day + st.durationDays - 1}-dekabr`
            }</strong></span>
            <span class="spec-datum">${ICONS.users} ${st.venue.capacity} delegat</span>
            <span class="spec-datum">${ICONS.bed} ${st.roomBlock.coveredRooms} xona (${st.durationDays} tun)</span>
          </div>
          <div>${splitNote}${expoNote}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-weight:600;" class="tnum">${formatUZS(st.stopTotal)}</div>
          <span class="badge badge-emerald" style="margin-top:5px;"><span class="status-dot"></span>${st.day}-dek bo‘sh</span>
        </div>
      </div>`;
    })
    .join("");
}

function sendRouteToBundle() {
  if (!state.aiGeneratedStops.length) generateAIRoute();
  if (state.aiGeneratedStops.length === 1) {
    const st = state.aiGeneratedStops[0];
    state.bundleMode = "single";
    state.selectedVenueId = st.venue.id;
    state.selectedDay = st.day;
    state.durationDays = st.durationDays;
    state.requiredRooms = st.roomsNeeded;
    if (st.expoQuote) {
      state.expoEnabled = true;
      state.expoStdBooths = st.expoQuote.std;
      state.expoVipBooths = st.expoQuote.vip;
      state.expoSetupDays = st.expoQuote.setup;
    } else {
      state.expoEnabled = false;
      state.expoSetupDays = 0;
    }
    state.selectedAddonIds = new Set(
      st.venue.addons.filter(a => a.vendorType === "catering_transfer").map(a => a.id)
    );
    switchScreen("bundle");
    showToast(`${st.venue.city} uchun Split Room Block va Ekspo paketi yuklandi`);
    return;
  }

  state.bundleMode = "route";
  const allTourAddonIds = [];
  state.aiGeneratedStops.forEach(st => {
    st.venue.addons.filter(a => a.vendorType !== "hotel").forEach(a => allTourAddonIds.push(a.id));
  });
  state.selectedAddonIds = new Set(allTourAddonIds);
  switchScreen("bundle");
  showToast(`${state.aiGeneratedStops.length} ta shahar uchun All-in-One paket yuklandi`);
}

// =========================================================
// SCREEN 4: ALL-IN-ONE BUNDLE + 12% QQS + STIR + DIDOX CONTRACT
// =========================================================
function toggleAddon(addonId) {
  if (state.selectedAddonIds.has(addonId)) {
    state.selectedAddonIds.delete(addonId);
  } else {
    state.selectedAddonIds.add(addonId);
  }
  renderBundleScreen();
}

function validateOrgFields() {
  const nameEl = document.getElementById("org-name");
  const innEl = document.getElementById("org-inn");
  const hintEl = document.getElementById("inn-hint");
  const btnEl = document.getElementById("submit-contract-btn");
  if (!nameEl || !innEl) return true;

  state.orgName = nameEl.value;
  state.orgInn = innEl.value.trim();

  const nameValid = state.orgName.trim().length >= 3;
  const innValid = /^\d{9}$/.test(state.orgInn);

  nameEl.classList.toggle("is-invalid", !nameValid);
  nameEl.classList.toggle("is-valid", nameValid);
  innEl.classList.toggle("is-invalid", !innValid);
  innEl.classList.toggle("is-valid", innValid);

  if (hintEl) {
    if (innValid) {
      hintEl.className = "field-hint valid";
      hintEl.innerHTML = `${ICONS.shieldCheck} 9 raqamli STIR formati to‘g‘ri (Didox tayyor)`;
    } else {
      hintEl.className = "field-hint invalid";
      hintEl.innerHTML = `${ICONS.alertCircle} STIR aniq 9 ta raqamdan iborat bo‘lishi kerak`;
    }
  }

  if (btnEl) btnEl.disabled = !(nameValid && innValid);
  return nameValid && innValid;
}

function renderBundleScreen() {
  const isRoute = state.bundleMode === "route" && state.aiGeneratedStops.length > 1;
  const venue = getVenue(state.selectedVenueId);
  const dur = isRoute ? 1 : state.durationDays;

  let venueBaseTotal = 0;
  let roomBlockTotal = 0;
  let expoTotal = 0;
  let addonsSum = 0;
  let breakdownLinesHtml = "";
  let addonsCardsHtml = "";

  if (isRoute) {
    state.aiGeneratedStops.forEach(st => {
      const v = st.venue;
      venueBaseTotal += v.pricePerDay;
      roomBlockTotal += st.roomBlock.totalCost;
      const nonRoomAddons = v.addons.filter(a => a.vendorType !== "hotel");
      const cityActiveAddons = nonRoomAddons.filter(a => state.selectedAddonIds.has(a.id));
      const cityAddonsTotal = cityActiveAddons.reduce((s, a) => s + a.price, 0);
      addonsSum += cityAddonsTotal;

      breakdownLinesHtml += `
        <div class="summary-line">
          <span><strong>${v.city}</strong> (${st.day}-dek): Zal + ${st.roomBlock.coveredRooms} xona + ${cityActiveAddons.length} xizmat</span>
          <strong class="tnum">${formatUZS(v.pricePerDay + st.roomBlock.totalCost + cityAddonsTotal)}</strong>
        </div>`;

      addonsCardsHtml += `
        <div class="city-stop-bundle" style="margin-bottom:12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
            <div>
              <span class="badge badge-gold mono">${st.step}-bekat · ${st.day}-dek</span>
              <strong style="font-size:14.5px;margin-left:6px;">${v.city} — ${v.name}</strong>
            </div>
            <span class="tnum" style="font-weight:600;font-size:13px;">Zal: ${formatUZS(v.pricePerDay)}</span>
          </div>
          ${
            st.roomBlock.allocations.length
              ? `<div style="margin-bottom:8px;padding:9px 12px;background:#FFFFFF;border:1px solid var(--hairline);border-radius:11px;font-size:12.5px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                   <span><strong>Xonalar bloki (${st.roomBlock.coveredRooms} xona):</strong> ${st.roomBlock.allocations.map(a => `${a.name} (${a.rooms})`).join(" + ")}</span>
                   <strong class="tnum">${formatUZS(st.roomBlock.totalCost)}</strong>
                 </div>`
              : ""
          }
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${nonRoomAddons
              .map(a => {
                const checked = state.selectedAddonIds.has(a.id);
                return `
                <div class="addon-row ${checked ? "checked" : ""}" tabindex="0" role="checkbox" aria-checked="${checked}"
                     onclick="toggleAddon('${a.id}')"
                     onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleAddon('${a.id}');}">
                  <div style="display:flex;align-items:center;gap:12px;">
                    <input class="addon-check" type="checkbox" tabindex="-1" ${checked ? "checked" : ""} onclick="event.stopPropagation(); toggleAddon('${a.id}')">
                    <div>
                      <span class="badge badge-sand" style="margin-bottom:3px;">${a.category}</span>
                      <div style="font-weight:600;font-size:13px;">${a.name}</div>
                      <div style="font-size:11.5px;color:var(--ink-secondary);">Hamkor: <strong style="font-weight:600;">${a.provider}</strong> · Zaxira: ${a.backupProvider || "Mavjud"}</div>
                    </div>
                  </div>
                  <div style="text-align:right;white-space:nowrap;">
                    <strong class="tnum">+${formatUZS(a.price)}</strong>
                  </div>
                </div>`;
              })
              .join("")}
          </div>
        </div>`;
    });
  } else {
    venueBaseTotal = venue.pricePerDay * dur;
    const rb = computeSplitRoomBlock(venue, state.requiredRooms, dur);
    roomBlockTotal = rb.totalCost;
    const expo = state.expoEnabled
      ? computeExpoQuote(venue, state.expoStdBooths, state.expoVipBooths, state.expoSetupDays)
      : null;
    expoTotal = expo ? expo.totalExpoCost : 0;

    // Exclude static hotel addon (replaced by live Split Room Block) and static expo addon when Expo SaaS is active
    const selectableAddons = venue.addons.filter(
      a => a.vendorType !== "hotel" && !(state.expoEnabled && a.vendorType === "expo_av")
    );
    const activeAddons = selectableAddons.filter(a => state.selectedAddonIds.has(a.id));
    addonsSum = activeAddons.reduce((s, a) => s + a.price * dur, 0);

    breakdownLinesHtml = `
      <div class="summary-line">
        <span style="color:var(--ink-secondary);">Kongress zali (${dur} kun)</span>
        <strong class="tnum">${formatUZS(venueBaseTotal)}</strong>
      </div>
      ${
        rb.requiredRooms > 0
          ? `<div class="summary-line">
               <span style="color:var(--ink-secondary);">Split Room Block (${rb.coveredRooms} xona · ${rb.allocations.length} mehmonxona)</span>
               <strong class="tnum">${formatUZS(roomBlockTotal)}</strong>
             </div>`
          : ""
      }
      ${
        expo && expoTotal > 0
          ? `<div class="summary-line">
               <span style="color:var(--ink-secondary);">Ekspo SaaS (${expo.std + expo.vip} stend${expo.setup ? ` + ${expo.setup}k montaj` : ""})</span>
               <strong class="tnum">${formatUZS(expoTotal)}</strong>
             </div>`
          : ""
      }
      ${activeAddons
        .map(
          a => `
        <div class="summary-line">
          <span style="color:var(--ink-secondary);">${a.category} (${a.provider})${dur > 1 ? ` ×${dur} kun` : ""}</span>
          <strong class="tnum">${formatUZS(a.price * dur)}</strong>
        </div>`
        )
        .join("")}`;

    const splitBlockCard =
      rb.allocations.length > 0
        ? `<div class="city-stop-bundle" style="margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
              <div style="display:flex;align-items:center;gap:7px;">
                <span class="badge ${rb.isSplit ? "badge-gold" : "badge-emerald"}">${ICONS.bed} ${rb.isSplit ? "Split Room Block" : "Xona bloki"}</span>
                <strong style="font-size:13.5px;">${rb.coveredRooms} xona · ${dur} tun</strong>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" onclick="switchScreen('detail')">Tahrirlash</button>
            </div>
            <div class="room-alloc-list">
              ${rb.allocations
                .map(
                  a => `<div class="room-alloc-row">
                    <span><strong>${a.name}</strong> <span class="mono" style="font-size:11px;color:var(--ink-secondary);">(${a.distanceKm} km)</span></span>
                    <span class="tnum"><strong>${a.rooms} xona</strong> · ${formatUZS(a.subtotal)}</span>
                  </div>`
                )
                .join("")}
            </div>
          </div>`
        : "";

    const expoBlockCard =
      expo && expoTotal > 0
        ? `<div class="city-stop-bundle" style="margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <div>
                <span class="badge badge-emerald">${ICONS.grid} Ko‘rgazma Stend SaaS</span>
                <strong style="font-size:13.5px;margin-left:6px;">${expo.std} ta 3×3m + ${expo.vip} ta 6×3m${expo.setup ? ` · ${expo.setup} kun montaj` : ""}</strong>
                <div class="mono" style="font-size:11.5px;color:var(--ink-secondary);margin-top:4px;">Maydon: ${expo.usedSqm}/${expo.maxSqm} m² · Elektr: ${expo.usedKw}/${expo.maxKw} kW</div>
              </div>
              <strong class="tnum">${formatUZS(expo.totalExpoCost)}</strong>
            </div>
          </div>`
        : "";

    addonsCardsHtml = `
      ${splitBlockCard}
      ${expoBlockCard}
      <div style="display:flex;flex-direction:column;gap:10px;">
        ${selectableAddons
          .map(a => {
            const checked = state.selectedAddonIds.has(a.id);
            return `
            <div class="addon-row ${checked ? "checked" : ""}" tabindex="0" role="checkbox" aria-checked="${checked}"
                 onclick="toggleAddon('${a.id}')"
                 onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleAddon('${a.id}');}">
              <div style="display:flex;align-items:center;gap:12px;">
                <input class="addon-check" type="checkbox" tabindex="-1" ${checked ? "checked" : ""} onclick="event.stopPropagation(); toggleAddon('${a.id}')">
                <div>
                  <span class="badge badge-sand" style="margin-bottom:4px;">${a.category}</span>
                  <div style="font-weight:600;font-size:13.5px;">${a.name}</div>
                  <div style="font-size:12px;color:var(--ink-secondary);">Hamkor: <strong style="font-weight:600;">${a.provider}</strong> · Zaxira: ${a.backupProvider || "Mavjud"}</div>
                </div>
              </div>
              <div style="text-align:right;white-space:nowrap;">
                <strong class="tnum">+${formatUZS(a.price * dur)}</strong>
                ${dur > 1 ? `<div style="font-size:11px;color:var(--ink-secondary);">${dur} kun uchun</div>` : ""}
              </div>
            </div>`;
          })
          .join("")}
      </div>`;
  }

  const subtotal = venueBaseTotal + roomBlockTotal + expoTotal + addonsSum;
  const vatAmount = Math.round(subtotal * 0.12);
  const grandTotal = subtotal + vatAmount;
  const platformCommission = Math.round(subtotal * 0.08);

  const setup = !isRoute && state.expoEnabled ? state.expoSetupDays : 0;
  const headerDesc = isRoute
    ? `${state.aiGeneratedStops.length} ta shahar bo‘ylab Korporativ Marshrut (${state.aiGeneratedStops.map(s => `${s.venue.city} ${s.day}-dek`).join(" → ")})`
    : `${venue.name} · ${dur === 1 ? `${state.selectedDay}-dekabr` : `${state.selectedDay}–${state.selectedDay + dur - 1}-dekabr`}, 2026 (${dur} kun${setup ? ` + ${setup}k montaj` : ""})`;

  document.getElementById("bundle-content").innerHTML = `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <div>
            <div style="font-size:11px;font-weight:600;color:var(--accent-brand);text-transform:uppercase;letter-spacing:0.55px;">
              ${isRoute ? "Ko‘p shaharli MICE & Sayohat paketi" : "Yagona operator (All-in-One) buyurtma"}
            </div>
            <h3 style="font-size:16px;margin-top:3px;">${headerDesc}</h3>
          </div>
          ${isRoute ? `<button type="button" class="btn btn-secondary btn-sm" onclick="state.bundleMode='single'; renderBundleScreen();">Faqat 1 ta maydonga o‘tish</button>` : ""}
        </div>
      </div>

      <div class="card">
        <h3 style="font-size:15px;margin-bottom:12px;">
          ${isRoute ? "Shaharma-shahar xona bloki, tarjima, ekspo va transfer" : `Xona bloki, Ekspo va mahalliy MICE xizmatlari (${venue.city})`}
        </h3>
        ${addonsCardsHtml}
      </div>

      <div class="card">
        <h3 style="font-size:15px;margin-bottom:12px;">Buyurtmachi kompaniya ma’lumotlari (Didox / E-IMZO)</h3>
        <div style="display:grid;grid-template-columns:1.25fr 0.75fr;gap:12px;">
          <div class="field-group">
            <label class="field-label" for="org-name">Kompaniya / Agentlik nomi</label>
            <input class="input" id="org-name" value="${state.orgName.replace(/"/g, "&quot;")}" oninput="validateOrgFields()">
          </div>
          <div class="field-group">
            <label class="field-label" for="org-inn">STIR (9 raqam)</label>
            <input class="input mono" id="org-inn" maxlength="9" inputmode="numeric" value="${state.orgInn}" oninput="validateOrgFields()">
            <div class="field-hint valid" id="inn-hint"></div>
          </div>
        </div>
      </div>
    </div>

    <aside class="card sticky-card">
      <h3 style="font-size:15.5px;margin-bottom:10px;">Korporativ smeta</h3>
      ${breakdownLinesHtml}
      <div class="summary-subtotal" style="margin-top:6px;">
        <span>Xizmatlar qiymati (QQSsiz)</span>
        <span class="tnum" style="font-weight:600;color:var(--ink-primary);">${formatUZS(subtotal)}</span>
      </div>
      <div class="summary-subtotal" style="padding-top:2px;">
        <span>QQS (12% · Didox EHF)</span>
        <span class="tnum" style="font-weight:600;color:var(--ink-primary);">${formatUZS(vatAmount)}</span>
      </div>

      <div class="summary-total">
        <span>Jami (QQS bilan)</span>
        <span class="tnum">${formatUZS(grandTotal)}</span>
      </div>

      <div style="font-size:11.5px;color:var(--ink-secondary);background:var(--bg-page);border:1px solid var(--hairline);border-radius:10px;padding:9px 11px;margin-bottom:12px;line-height:1.45;">
        <strong>Komissiya shartnomasi:</strong> Mijoz 1 ta shartnoma imzolaydi; platforma haqi (<span class="mono">8%</span> — ${formatUZS(platformCommission)}) hamkorlardan olinadi, mijoz narxiga qo‘shilmaydi.
      </div>

      <button type="button" class="btn btn-primary" id="submit-contract-btn" style="width:100%;" onclick="submitBookingAndContract(${subtotal}, ${vatAmount}, ${grandTotal}, ${platformCommission})">
        ${ICONS.shieldCheck} Bron yuborish &amp; Shartnoma yaratish
      </button>
    </aside>
  `;

  validateOrgFields();
}

function submitBookingAndContract(subtotal, vatAmount, totalPrice, platformCommission) {
  if (!validateOrgFields()) {
    showToast("Iltimos, to‘g‘ri kompaniya nomi va 9 raqamli STIR kiriting");
    return;
  }

  const isRoute = state.bundleMode === "route" && state.aiGeneratedStops.length > 1;
  const venue = getVenue(state.selectedVenueId);
  const orgName = state.orgName.trim();
  const orgInn = state.orgInn.trim();
  const day = state.selectedDay;
  const dur = isRoute ? 1 : state.durationDays;
  const setupDays = !isRoute && state.expoEnabled ? state.expoSetupDays : 0;

  // Double-booking conflict check (409 guard)
  if (!isRoute && !isVenueFreeForRange(venue, day, dur, setupDays)) {
    showToast("409 Conflict: Tanlangan sanalardan biri allaqachon band! Boshqa sana tanlang.");
    return;
  }

  const bookingId = "KRV-2026-" + Math.floor(850 + Math.random() * 140);
  const dispatches = [];

  if (isRoute) {
    state.aiGeneratedStops.forEach(st => {
      if (!st.venue.bookedDays.includes(st.day) && !st.venue.pendingDays.includes(st.day)) {
        st.venue.pendingDays.push(st.day);
      }
      dispatches.push({
        id: `DSP-${++dispatchSeq}`,
        vendorType: "venue",
        vendorName: `${st.venue.city} · ${st.venue.name}`,
        summary: `${st.day}-dekabr · Zal (${st.delegates} delegat)`,
        amount: st.venue.pricePerDay,
        status: "pending",
        isBackup: false,
        backupProvider: null
      });
      if (st.roomBlock.allocations.length) {
        const primary = st.roomBlock.allocations[0];
        dispatches.push({
          id: `DSP-${++dispatchSeq}`,
          vendorType: "hotel",
          vendorName: primary.name,
          summary: `${st.day}-dekabr · ${st.roomBlock.coveredRooms} xona kvotasi`,
          amount: st.roomBlock.totalCost,
          status: "pending",
          isBackup: false,
          backupProvider: st.roomBlock.allocations[1]?.name ? `${st.roomBlock.allocations[1].name} (Zaxira)` : null
        });
      }
    });
  } else {
    for (let d = day - setupDays; d < day + dur; d++) {
      if (!venue.bookedDays.includes(d) && !venue.pendingDays.includes(d)) {
        venue.pendingDays.push(d);
      }
    }

    const expo = state.expoEnabled
      ? computeExpoQuote(venue, state.expoStdBooths, state.expoVipBooths, setupDays)
      : null;
    const rb = computeSplitRoomBlock(venue, state.requiredRooms, dur);

    // 1. Hall + Expo dispatch (price isolated to hall + expo only)
    dispatches.push({
      id: `DSP-${++dispatchSeq}`,
      vendorType: "venue",
      vendorName: venue.name,
      summary: `${day}${dur > 1 ? `–${day + dur - 1}` : ""}-dekabr${setupDays ? ` (+${setupDays}k montaj)` : ""} · ${
        expo ? `${expo.std + expo.vip} stend (${expo.usedKw} kW)` : `${venue.capacity} delegat`
      }`,
      amount: venue.pricePerDay * dur + (expo ? expo.totalExpoCost : 0),
      status: "pending",
      isBackup: false,
      backupProvider: null
    });

    // 2. Separate dispatch per hotel in Split Room Block
    rb.allocations.forEach((h, idx) => {
      const nextFallback = venue.partnerHotels?.[idx + 1]?.name || `${venue.city.split(" ")[0]} Reserve Hotel`;
      dispatches.push({
        id: `DSP-${++dispatchSeq}`,
        vendorType: "hotel",
        vendorName: h.name,
        summary: `${day}${dur > 1 ? `–${day + dur - 1}` : ""}-dekabr (${dur} tun) · ${h.rooms} ta xona bloki (${h.distanceKm} km)`,
        amount: h.subtotal,
        status: "pending",
        isBackup: false,
        backupProvider: idx === 0 ? null : `${nextFallback} (Zaxira)`
      });
    });

    // 3. Separate dispatch per selected local service (Transfer / Catering / AV) with Backup Vendor
    const selectableAddons = venue.addons.filter(
      a => a.vendorType !== "hotel" && !(state.expoEnabled && a.vendorType === "expo_av")
    );
    selectableAddons
      .filter(a => state.selectedAddonIds.has(a.id))
      .forEach(a => {
        dispatches.push({
          id: `DSP-${++dispatchSeq}`,
          vendorType: a.vendorType || "catering_transfer",
          vendorName: a.provider,
          summary: `${day}-dekabr · ${a.name}`,
          amount: a.price * dur,
          status: "pending",
          isBackup: false,
          backupProvider: a.backupProvider || `${venue.city.split(" ")[0]} Express Reserve (Zaxira)`,
          backupPrice: a.backupPrice ? a.backupPrice * dur : Math.round(a.price * dur * 1.03)
        });
      });
  }

  const dateLabel = isRoute
    ? `${state.aiGeneratedStops[0].day}–${state.aiGeneratedStops[state.aiGeneratedStops.length - 1].day}-dekabr (${state.aiGeneratedStops.length} shahar)`
    : dur === 1
    ? `${day}-dekabr, 2026 (1 kun)`
    : `${day}–${day + dur - 1}-dekabr, 2026 (${dur} kun${setupDays ? ` + ${setupDays}k montaj` : ""})`;

  const newBooking = {
    id: bookingId,
    venueId: venue.id,
    venueName: isRoute ? `MICE Tur: ${state.aiGeneratedStops.map(s => s.venue.city).join(" → ")}` : venue.name,
    city: isRoute ? `${state.aiGeneratedStops.length} viloyat` : venue.city,
    day,
    durationDays: dur,
    setupDays,
    isRoute,
    routeStops: isRoute ? state.aiGeneratedStops.map(s => ({ venueId: s.venue.id, day: s.day })) : null,
    dateLabel,
    organizer: orgName,
    inn: orgInn,
    addonsCount: dispatches.length,
    subtotal,
    vatAmount,
    totalPrice,
    platformCommission,
    status: "pending",
    createdAt: "Hozirgina",
    dispatches
  };

  state.bookings.unshift(newBooking);
  updatePendingBadge();
  openContractModal(newBooking);
  showToast(`Bron ${dispatches.length} ta hamkorga alohida Telegram xabar bo‘lib yuborildi`);
}

function openContractModal(booking) {
  const modal = document.getElementById("contract-modal");
  const docHash = computeContractHash(`${booking.id}-${booking.inn}-${booking.totalPrice}`);
  const subtotal = booking.subtotal ?? Math.round(booking.totalPrice / 1.12);
  const vatAmount = booking.vatAmount ?? booking.totalPrice - subtotal;

  document.getElementById("modal-contract-title").textContent = `B2B Shartnoma #${booking.id}`;
  document.getElementById("modal-contract-meta").textContent =
    `Sana: 21.11.2026 · Didox 12% QQS EHF · Yagona Komissiya Shartnomasi`;

  const vendorRows = (booking.dispatches || [])
    .map(
      d => `
      <tr>
        <td style="padding:7px 10px;border-bottom:1px solid var(--hairline);font-weight:600;">${d.vendorName}</td>
        <td style="padding:7px 10px;border-bottom:1px solid var(--hairline);color:var(--ink-secondary);">${d.summary}</td>
        <td style="padding:7px 10px;border-bottom:1px solid var(--hairline);text-align:right;" class="tnum">${formatUZS(d.amount)}</td>
      </tr>`
    )
    .join("");

  document.getElementById("modal-contract-body").innerHTML = `
    <div style="background:var(--bg-page);border:1px solid var(--hairline);border-radius:16px;corner-shape:superellipse(1.55);padding:16px;font-size:13px;line-height:1.6;">
      <p><strong>1. Shartnoma predmeti:</strong> Operator («KARVON» MChJ) Buyurtmachiga (<em>${booking.organizer}</em>, STIR: <span class="mono">${booking.inn}</span>) <strong>${booking.dateLabel}</strong> muddatida <em>${booking.venueName}</em> maydoni, xonalar kvotasi va tanlangan MICE xizmatlarini (${booking.dispatches ? booking.dispatches.length : booking.addonsCount} ta tasdiqlangan ijrochi) taqdim etadi.</p>
      <p style="margin-top:8px;"><strong>2. Moliyaviy hisob-kitob:</strong> Asosiy qiymat <strong class="tnum">${formatUZS(subtotal)}</strong> + QQS (12%) <strong class="tnum">${formatUZS(vatAmount)}</strong> = jami <strong class="tnum">${formatUZS(booking.totalPrice)}</strong>. E-IMZO imzosidan so‘ng Didox EHF avtomatik shakllanadi.</p>
    </div>

    ${
      vendorRows
        ? `<div style="margin-top:14px;border:1px solid var(--hairline);border-radius:12px;overflow:hidden;">
             <table style="width:100%;border-collapse:collapse;font-size:12px;">
               <thead>
                 <tr style="background:var(--bg-track);text-align:left;font-size:10.5px;text-transform:uppercase;color:var(--ink-secondary);">
                   <th style="padding:8px 10px;">Ijrochi (Dispatch)</th>
                   <th style="padding:8px 10px;">Xizmat qismi</th>
                   <th style="padding:8px 10px;text-align:right;">Qiymat (QQSsiz)</th>
                 </tr>
               </thead>
               <tbody>${vendorRows}</tbody>
             </table>
           </div>`
        : ""
    }

    <div style="display:grid;grid-template-columns:1fr 116px;gap:16px;margin-top:16px;align-items:center;">
      <div style="font-size:12.5px;color:var(--ink-secondary);line-height:1.65;">
        <div><strong>Buyurtmachi:</strong> ${booking.organizer} (STIR <span class="mono">${booking.inn}</span>)</div>
        <div><strong>Operator:</strong> «KARVON» B2B MICE Ekotizimi (Vositachilik / Komissiya shartnomasi)</div>
        <div><strong>Hujjat xeshi:</strong> <span class="mono" style="font-size:11.5px;color:var(--ink-primary);">${docHash}</span></div>
      </div>
      <div style="border:1px solid var(--hairline-strong);padding:8px;border-radius:10px;text-align:center;background:#FFF;">
        <svg viewBox="0 0 60 60" width="76" height="76">
          <rect width="60" height="60" fill="#FFF"/>
          <rect x="4" y="4" width="16" height="16" fill="none" stroke="#2D140E" stroke-width="3"/>
          <rect x="9" y="9" width="6" height="6" fill="#2D140E"/>
          <rect x="40" y="4" width="16" height="16" fill="none" stroke="#2D140E" stroke-width="3"/>
          <rect x="45" y="9" width="6" height="6" fill="#2D140E"/>
          <rect x="4" y="40" width="16" height="16" fill="none" stroke="#2D140E" stroke-width="3"/>
          <rect x="9" y="45" width="6" height="6" fill="#2D140E"/>
          <path d="M26 8h8v8h-8zM26 24h10v6H26zM8 26h10v6H8zM24 38h12v8H24zM42 26h14v10H42zM40 42h16v14H40z" fill="#2D140E"/>
        </svg>
        <div class="mono" style="font-size:9px;font-weight:600;color:var(--ink-secondary);">DIDOX QR</div>
      </div>
    </div>
  `;
  modal.classList.add("open");
}

function closeContractModal(e) {
  if (!e || e.target.id === "contract-modal") {
    document.getElementById("contract-modal").classList.remove("open");
  }
}

// =========================================================
// SCREEN 5: OWNER CRM + MULTI-VENDOR TELEGRAM DISPATCH & FALLBACK
// =========================================================
function updatePendingBadge() {
  const count = state.bookings.filter(b => b.status === "pending" || b.status === "partial").length;
  const badge = document.getElementById("pending-badge");
  badge.textContent = count;
  badge.style.display = count > 0 ? "inline-block" : "none";
}

function setTgChannel(channel) {
  state.tgChannel = channel;
  document.querySelectorAll(".tg-channel-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.channel === channel);
  });
  renderOwnerScreen();
}

function syncBookingCalendarStatus(booking, targetState) {
  const applyToVenue = (v, start, dur, setup) => {
    for (let d = start - setup; d < start + dur; d++) {
      v.pendingDays = v.pendingDays.filter(x => x !== d);
      if (targetState === "booked" && !v.bookedDays.includes(d)) v.bookedDays.push(d);
      if (targetState === "free") v.bookedDays = v.bookedDays.filter(x => x !== d);
    }
  };
  if (booking.isRoute && booking.routeStops) {
    booking.routeStops.forEach(rs => applyToVenue(getVenue(rs.venueId), rs.day, 1, 0));
  } else {
    applyToVenue(getVenue(booking.venueId), booking.day, booking.durationDays || 1, booking.setupDays || 0);
  }
}

function handleDispatchDecision(bookingId, dispatchId, decision) {
  const booking = state.bookings.find(b => b.id === bookingId);
  if (!booking) return;
  const disp = (booking.dispatches || []).find(d => d.id === dispatchId);
  if (!disp || disp.status !== "pending") return;

  if (decision === "approved") {
    disp.status = "approved";
    const activeDispatches = booking.dispatches.filter(d => d.status !== "reassigned");
    const allApproved = activeDispatches.every(d => d.status === "approved");
    if (allApproved) {
      booking.status = "approved";
      syncBookingCalendarStatus(booking, "booked");
      showToast(`#${booking.id}: Barcha hamkorlar tasdiqladi — kalendarda «Band» bo‘ldi`);
    } else {
      booking.status = "partial";
      showToast(`${disp.vendorName} tasdiqladi (${activeDispatches.filter(d => d.status === "approved").length}/${activeDispatches.length})`);
    }
  } else {
    // Reject: Auto-reassign to Backup Vendor if non-venue and backup exists!
    if (disp.vendorType !== "venue" && !disp.isBackup && disp.backupProvider) {
      disp.status = "reassigned";
      const backupDisp = {
        id: `DSP-${++dispatchSeq}`,
        vendorType: disp.vendorType,
        vendorName: disp.backupProvider,
        summary: `${disp.summary} (Zaxira hamkor)`,
        amount: disp.backupPrice || disp.amount,
        status: "pending",
        isBackup: true,
        backupProvider: null
      };
      booking.dispatches.push(backupDisp);
      showToast(`Asosiy hamkor band — so‘rov avtomatik «${disp.backupProvider}» ga yuborildi`);
    } else {
      disp.status = "rejected";
      booking.status = "rejected";
      syncBookingCalendarStatus(booking, "free");
      showToast(`#${booking.id} rad etildi — sanalar kalendarda bo‘shatildi`);
    }
  }

  updatePendingBadge();
  renderOwnerScreen();
}

function createDemoIncomingBooking() {
  const v = DATA.venues[2]; // Farg‘ona or random free
  const pick = isVenueFreeForRange(v, 19, 1, 0) ? v : DATA.venues[Math.floor(Math.random() * 6)];
  const freeDay = getNextAvailableDay(pick, 10) || 19;
  pick.pendingDays.push(freeDay);

  const trAddon = pick.addons.find(a => a.vendorType === "catering_transfer") || pick.addons[pick.addons.length - 1];
  const rb = computeSplitRoomBlock(pick, Math.min(140, pick.zones.rooms + 30), 1);
  const subtotal = pick.pricePerDay + rb.totalCost + trAddon.price;
  const vatAmount = Math.round(subtotal * 0.12);

  const newB = {
    id: "KRV-2026-" + Math.floor(850 + Math.random() * 140),
    venueId: pick.id,
    venueName: pick.name,
    city: pick.city,
    day: freeDay,
    durationDays: 1,
    setupDays: 0,
    dateLabel: `${freeDay}-dekabr, 2026 (1 kun)`,
    organizer: "Central Asia Trade Summit (140 delegat)",
    inn: "307221904",
    addonsCount: 3,
    subtotal,
    vatAmount,
    totalPrice: subtotal + vatAmount,
    platformCommission: Math.round(subtotal * 0.08),
    status: "pending",
    createdAt: "Hozirgina",
    dispatches: [
      {
        id: `DSP-${++dispatchSeq}`,
        vendorType: "venue",
        vendorName: pick.name,
        summary: `${freeDay}-dekabr · Konferensiya zali (140 delegat)`,
        amount: pick.pricePerDay,
        status: "pending",
        isBackup: false,
        backupProvider: null
      },
      {
        id: `DSP-${++dispatchSeq}`,
        vendorType: "hotel",
        vendorName: rb.allocations[0]?.name || `${pick.city} Hotel`,
        summary: `${freeDay}-dekabr (1 tun) · ${rb.coveredRooms} ta xona bloki`,
        amount: rb.totalCost,
        status: "pending",
        isBackup: false,
        backupProvider: rb.allocations[1]?.name ? `${rb.allocations[1].name} (Zaxira)` : null
      },
      {
        id: `DSP-${++dispatchSeq}`,
        vendorType: "catering_transfer",
        vendorName: trAddon.provider,
        summary: `${freeDay}-dekabr · ${trAddon.name}`,
        amount: trAddon.price,
        status: "pending",
        isBackup: false,
        backupProvider: trAddon.backupProvider || `${pick.city} Express Reserve (Zaxira)`
      }
    ]
  };
  state.bookings.unshift(newB);
  updatePendingBadge();
  renderOwnerScreen();
  showToast(`Yangi bron (${pick.city}) 3 ta hamkorga bo‘lib yuborildi`);
}

function resetDemoState() {
  INITIAL_SNAPSHOT.venuesCalendars.forEach(snap => {
    const v = getVenue(snap.id);
    v.bookedDays = [...snap.bookedDays];
    v.pendingDays = [...snap.pendingDays];
  });
  state.bookings = JSON.parse(JSON.stringify(INITIAL_SNAPSHOT.bookings));
  state.tgChannel = "all";
  document.querySelectorAll(".tg-channel-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.channel === "all");
  });
  updatePendingBadge();
  renderOwnerScreen();
  showToast("Demo bazasi boshlang‘ich holatga qaytarildi");
}

function vendorTypeLabel(vt) {
  if (vt === "venue") return "Zal";
  if (vt === "hotel") return "Mehmonxona";
  if (vt === "expo_av") return "Ekspo/AV";
  return "Transfer/Keytering";
}

function renderOwnerScreen() {
  const pendingCount = state.bookings.filter(b => b.status === "pending" || b.status === "partial").length;
  const approvedList = state.bookings.filter(b => b.status === "approved");
  const approvedSum = approvedList.reduce((s, b) => s + b.totalPrice, 0);

  document.getElementById("owner-kpis").innerHTML = `
    <div class="impact-card gold">
      <div class="impact-label">Tasdiq jarayonida</div>
      <div class="impact-val tnum">${pendingCount} ta bron</div>
    </div>
    <div class="impact-card emerald">
      <div class="impact-label">To‘liq tasdiqlangan</div>
      <div class="impact-val tnum">${approvedList.length} ta</div>
    </div>
    <div class="impact-card">
      <div class="impact-label">Tasdiqlangan aylanma</div>
      <div class="impact-val tnum">${formatUZS(approvedSum)}</div>
    </div>
  `;

  document.getElementById("owner-bookings-tbody").innerHTML = state.bookings
    .map(b => {
      let badge = '<span class="badge badge-gold">Kutilmoqda</span>';
      if (b.status === "partial") badge = '<span class="badge badge-terracotta">Qisman tasdiq</span>';
      if (b.status === "approved") badge = '<span class="badge badge-emerald">Tasdiqlandi</span>';
      if (b.status === "rejected") badge = '<span class="badge badge-crimson">Rad etildi</span>';

      const dispatchPills = (b.dispatches || [])
        .map(d => {
          const stLabel =
            d.status === "approved"
              ? "OK"
              : d.status === "reassigned"
              ? "Zaxiraga o‘tdi"
              : d.status === "rejected"
              ? "Rad"
              : "Kutmoqda";
          return `<span class="dispatch-pill ${d.status}" title="${d.vendorName}">${vendorTypeLabel(d.vendorType)}${
            d.isBackup ? " (Zaxira)" : ""
          }: ${stLabel}</span>`;
        })
        .join("");

      return `
      <tr>
        <td>
          <strong class="mono" style="font-size:12.5px;">${b.id}</strong>
          <div style="font-size:11.5px;color:var(--ink-secondary);margin-top:2px;">${b.dateLabel}</div>
        </td>
        <td>
          <strong style="font-weight:600;">${b.venueName}</strong>
          <div style="font-size:12px;color:var(--ink-secondary);margin-top:2px;">${b.organizer}</div>
          <div class="dispatch-list">${dispatchPills}</div>
        </td>
        <td class="tnum"><strong style="font-weight:600;">${formatUZS(b.totalPrice)}</strong></td>
        <td>${badge}</td>
      </tr>`;
    })
    .join("");

  // Flatten multi-vendor dispatches into Telegram feed filtered by selected vendor channel
  const tgFeed = document.getElementById("tg-chat-feed");
  const allItems = [];
  [...state.bookings].reverse().forEach(b => {
    (b.dispatches || []).forEach(d => {
      allItems.push({ booking: b, disp: d });
    });
  });

  const filteredItems = allItems.filter(({ disp }) => {
    if (state.tgChannel === "all") return true;
    if (state.tgChannel === "venue") return disp.vendorType === "venue";
    if (state.tgChannel === "hotel") return disp.vendorType === "hotel";
    return disp.vendorType === "catering_transfer" || disp.vendorType === "expo_av";
  });

  const isolationBanner =
    state.tgChannel === "all"
      ? `<div class="tg-isolation-note">Har bir ijrochi faqat o‘z buyurtmasi va o‘z summasini ko‘radi</div>`
      : `<div class="tg-isolation-note">Faqat <strong>${
          state.tgChannel === "venue" ? "Zal menejeri" : state.tgChannel === "hotel" ? "Mehmonxona" : "Transfer / Keytering"
        }</strong> telefoni ko‘rinishi (boshqalar narxi yashirilgan)</div>`;

  tgFeed.innerHTML =
    isolationBanner +
    filteredItems
      .map(({ booking: b, disp: d }) => {
        const actions =
          d.status === "pending"
            ? `<div class="tg-msg-actions">
                 <button type="button" class="tg-inline-btn approve" onclick="handleDispatchDecision('${b.id}', '${d.id}', 'approved')">${ICONS.check} Tasdiqlash</button>
                 <button type="button" class="tg-inline-btn reject" onclick="handleDispatchDecision('${b.id}', '${d.id}', 'rejected')">${ICONS.x} Band</button>
               </div>`
            : d.status === "approved"
            ? `<div class="tg-decision-note approved">${ICONS.check} <span>Tasdiqlandi · Tizimda real vaqtda yangilandi</span></div>`
            : d.status === "reassigned"
            ? `<div class="tg-decision-note" style="background:var(--accent-soft);color:var(--accent-soft-text);">${ICONS.refresh} <span>Band — avtomatik zaxira hamkorga o‘tkazildi</span></div>`
            : `<div class="tg-decision-note rejected">${ICONS.x} <span>Rad etildi · Sana kalendarda bo‘shatildi</span></div>`;

        return `
        <div class="tg-msg">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px;">
            <span class="badge ${d.isBackup ? "badge-terracotta" : "badge-sand"}" style="font-size:10px;padding:2px 7px;">
              ${vendorTypeLabel(d.vendorType)}${d.isBackup ? " · Zaxira" : ""}
            </span>
            <span class="mono" style="font-size:10.5px;color:var(--ink-muted);">#${b.id} · ${d.id}</span>
          </div>
          <div><span style="color:var(--ink-secondary);">Hamkor:</span> <strong>${d.vendorName}</strong></div>
          <div><span style="color:var(--ink-secondary);">Vazifa:</span> ${d.summary}</div>
          <div><span style="color:var(--ink-secondary);">Sizning tushumingiz:</span> <strong class="tnum">${formatUZS(d.amount)}</strong></div>
          ${actions}
        </div>`;
      })
      .join("");

  tgFeed.scrollTop = tgFeed.scrollHeight;
}

document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    const modal = document.getElementById("contract-modal");
    if (modal && modal.classList.contains("open")) closeContractModal();
  }
});

document.addEventListener("DOMContentLoaded", () => {
  initFilters();
  updatePendingBadge();
  renderCatalog();
  runBriefParser();
});
