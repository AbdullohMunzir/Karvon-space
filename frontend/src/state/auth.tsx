import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ApiError, setUnauthorizedHandler } from "../api/client";
import * as api from "../api/endpoints";
import type { User } from "../api/types";

type Status = "loading" | "anonymous" | "authenticated";
interface Ctx {
  status: Status; user: User | null;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, fullName: string) => Promise<void>;
  logout: () => Promise<void>;
}
const AuthCtx = createContext<Ctx | null>(null);

/** Sessiya holati. Token JavaScript'ga ko'rinmaydi (HttpOnly cookie): faqat /api/auth/me orqali "kirganmi" bilinadi. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<Status>("loading");

  useEffect(() => {
    const ctl = new AbortController();
    api.getMe(ctl.signal).then((u) => { setUser(u); setStatus("authenticated"); }, (e) => {
      if ((e as Error).name !== "AbortError") { setUser(null); setStatus("anonymous"); }
    });
    // keyingi so'rovlarda sessiya tugasa (401), foydalanuvchi login'ga qaytadi
    setUnauthorizedHandler(() => { setUser(null); setStatus("anonymous"); });
    return () => { ctl.abort(); setUnauthorizedHandler(null); };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const u = await api.login({ email, password });
    setUser(u); setStatus("authenticated");
  }, []);
  const register = useCallback(async (email: string, password: string, full_name: string) => {
    const u = await api.register({ email, password, full_name });
    setUser(u); setStatus("authenticated");
  }, []);
  const logout = useCallback(async () => {
    try { await api.logout(); } catch (e) { if (!(e instanceof ApiError)) throw e; }
    setUser(null); setStatus("anonymous");
    try { sessionStorage.clear(); } catch { /* e'tiborsiz */ }   // qoralama keyingi foydalanuvchiga o'tmasin
  }, []);

  const value = useMemo(() => ({ status, user, login, register, logout }), [status, user, login, register, logout]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth(): Ctx {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("AuthProvider yo'q");
  return c;
}
