import { useEffect, useState, type ReactNode } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../state/auth";
import { LangSwitcher, useI18n } from "../state/i18n";
import { CommandSearch } from "./CommandSearch";
import {
  IconBuilding,
  IconCalendar,
  IconClose,
  IconDashboard,
  IconDocument,
  IconMenu,
  IconSearch,
  IconSend,
  IconWallet,
} from "./Icons";
import { Badge, Skeleton } from "./Ui";

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
}

const navClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13.5px] font-medium transition ${
    isActive
      ? "bg-espresso-soft text-white shadow-xs"
      : "text-white/75 hover:bg-white/8 hover:text-white"
  }`;

export function Layout() {
  const { status, user } = useAuth();
  const { tr } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (status === "loading" && !user) {
    return (
      <div className="min-h-screen bg-page p-6">
        <Skeleton className="mx-auto max-w-6xl h-64" />
      </div>
    );
  }

  const navItems: NavItem[] = [
    { to: "/", label: tr("Bosh sahifa", "Главная", "Dashboard"), icon: <IconDashboard />, end: true },
    { to: "/venues", label: tr("Tadbir yaratish", "Создать событие", "Create event"), icon: <IconBuilding /> },
    { to: "/booking", label: tr("Yagona smeta", "Единая смета", "Unified quote"), icon: <IconWallet /> },
    { to: "/bookings", label: tr("Bronlar", "Бронирования", "Bookings"), icon: <IconCalendar /> },
    { to: "/telegram-bot", label: tr("Telegram Bot (Live)", "Telegram Бот (Live)", "Telegram Bot (Live)"), icon: <IconSend /> },
    { to: "/documents", label: tr("Hujjatlar (Didox)", "Документы (Didox)", "Documents (Didox)"), icon: <IconDocument /> },
  ];

  const sidebarContent = (
    <div className="flex h-full flex-col bg-espresso text-white">
      <div className="flex items-center justify-between px-5 py-5">
        <NavLink to="/" onClick={() => setMobileOpen(false)} className="flex items-center gap-3" aria-label={tr("KARVON bosh sahifa", "Главная KARVON", "KARVON home")}>
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand/90 p-1.5 shadow-sm">
            <img src="/karvon-mark-white.svg" alt="" className="h-full w-full" />
          </div>
          <span className="leading-tight">
            <span className="block font-display text-lg font-bold tracking-wide text-white">KARVON</span>
            <span className="block text-[9.5px] font-semibold uppercase tracking-[0.18em] text-white/60">MICE B2B</span>
          </span>
        </NavLink>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label={tr("Menyuni yopish", "Закрыть меню", "Close menu")}
          className="grid h-9 w-9 place-items-center rounded-xl text-white/70 hover:bg-white/10 lg:hidden"
        >
          <IconClose />
        </button>
      </div>

      <nav aria-label={tr("Asosiy", "Основное", "Main")} className="flex-1 overflow-y-auto px-3 pb-4">
        <SidebarGroup title={tr("Tadbir platformasi", "Платформа", "Event Workspace")} items={navItems} onPick={() => setMobileOpen(false)} />
      </nav>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-page text-ink">
      <aside className="sticky top-0 hidden h-screen w-[252px] shrink-0 lg:block">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="w-[264px] max-w-[82vw] shadow-2xl">{sidebarContent}</div>
          <button type="button" aria-label={tr("Yopish", "Закрыть", "Close")} onClick={() => setMobileOpen(false)} className="flex-1 bg-espresso-deep/50 backdrop-blur-xs" />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[64px] items-center justify-between gap-3 border-b border-line/80 bg-card/95 px-4 backdrop-blur sm:px-6 xl:px-7">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label={tr("Menyuni ochish", "Открыть меню", "Open menu")}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-page text-ink lg:hidden"
            >
              <IconMenu />
            </button>
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="flex h-10 w-full max-w-lg items-center justify-between gap-3 rounded-xl border border-line bg-page/90 px-3.5 text-left text-sm text-ink2 transition hover:border-copper/50 hover:bg-card"
            >
              <span className="flex min-w-0 items-center gap-2.5 truncate">
                <IconSearch className="shrink-0 text-ink2" />
                <span className="truncate">{tr("Maydon yoki bron qidirish…", "Поиск площадки или брони…", "Search venue or booking…")}</span>
              </span>
              <kbd className="hidden rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink2 sm:inline">⌘K</kbd>
            </button>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <LangSwitcher />

            <div className="hidden items-center gap-2 border-l border-line pl-3 sm:flex">
              <Badge tone="brand">KARVON Demo</Badge>
            </div>
          </div>
        </header>

        <main className="w-full flex-1 px-4 pb-12 pt-5 sm:px-6 xl:px-7">
          <Outlet />
        </main>
      </div>

      <CommandSearch open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}

function SidebarGroup({ title, items, onPick }: { title: string; items: NavItem[]; onPick: () => void }) {
  return (
    <div>
      <p className="mb-1.5 px-3.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/45">{title}</p>
      <ul className="space-y-0.5">
        {items.map((it) => (
          <li key={it.to}>
            <NavLink to={it.to} end={it.end} onClick={onPick} className={navClass}>
              {it.icon}
              <span className="truncate">{it.label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
