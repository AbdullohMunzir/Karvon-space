/** Telegram Mini App SDK'ning bizga kerak bo'lgan qismi (rasmiy script: telegram.org/js/telegram-web-app.js). */
export interface TgWebApp {
  initData: string;
  ready(): void;
  expand(): void;
  showConfirm?(message: string, cb: (ok: boolean) => void): void;
  HapticFeedback?: {
    notificationOccurred(type: "error" | "success" | "warning"): void;
    impactOccurred(style: "light" | "medium" | "heavy"): void;
  };
}

declare global {
  interface Window { Telegram?: { WebApp?: TgWebApp } }
}

export const getTg = (): TgWebApp | undefined => window.Telegram?.WebApp;

/** Telegram ichida ochilganmi (imzolangan initData bor). */
export const hasInitData = (): boolean => Boolean(getTg()?.initData);

/** Autentifikatsiya sarlavhalari. Dev yo'li (`X-Dev-User-Id`) faqat `npm run dev` da mavjud: build'da olib tashlanadi. */
export function authHeaders(): Record<string, string> {
  const init = getTg()?.initData;
  if (init) return { Authorization: `tma ${init}` };
  if (import.meta.env.DEV && import.meta.env.VITE_DEV_USER_ID) {
    return { "X-Dev-User-Id": String(import.meta.env.VITE_DEV_USER_ID) };
  }
  return {};
}

export function confirmAction(message: string): Promise<boolean> {
  const tg = getTg();
  if (tg?.showConfirm) return new Promise((resolve) => tg.showConfirm!(message, resolve));
  return Promise.resolve(window.confirm(message));
}

export const haptic = (type: "error" | "success" | "warning") => getTg()?.HapticFeedback?.notificationOccurred(type);
