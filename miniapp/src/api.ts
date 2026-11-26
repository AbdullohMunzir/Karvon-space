import { authHeaders } from "./telegram";
import type { Decision, DecisionResult, DispatchStatus, PartnerDispatch, PartnerMe } from "./types";

export const API_URL: string = (import.meta.env.VITE_API_URL ?? "http://localhost:8000").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...authHeaders(), ...init.headers },
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Server bilan aloqa yo‘q. Internetni tekshirib qayta urinib ko‘ring.");
  }
  if (!res.ok) {
    let code = "ERROR";
    let message = "Xatolik yuz berdi. Keyinroq qayta urinib ko‘ring.";
    try {
      const body = await res.json();
      code = body?.error?.code ?? code;
      message = body?.error?.message ?? message; // backend xabarlari o'zbek tilida
    } catch { /* javob JSON emas */ }
    throw new ApiError(res.status, code, message);
  }
  return res.json() as Promise<T>;
}

export const getMe = () => request<PartnerMe>("/api/partner/me");

export const getDispatches = (status: DispatchStatus | "all" = "all") =>
  request<{ items: PartnerDispatch[] }>(`/api/partner/dispatches?status=${status}`).then((r) => r.items);

export const decide = (id: string, decision: Decision) =>
  request<DecisionResult>(`/api/partner/dispatches/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ decision }),
  });

/** ws(s)://.../api/ws/updates. API_URL bo'sh bo'lsa (Mini App backend bilan bir manzilda) joriy manzildan olinadi. */
export const wsUrl = (): string =>
  API_URL
    ? API_URL.replace(/^http/, "ws") + "/api/ws/updates"
    : `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/api/ws/updates`;
