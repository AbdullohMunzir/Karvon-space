const DEFAULT_API = import.meta.env.DEV ? "http://localhost:8000" : "";
export const API_URL: string = (import.meta.env.VITE_API_URL ?? DEFAULT_API).replace(/\/$/, "");

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

/** 401 kelganda (sessiya tugagan) AuthProvider shu orqali xabardor qilinadi: foydalanuvchi login sahifasiga yo'naltiriladi. */
let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: (() => void) | null) => {
  onUnauthorized = fn;
};

/** Backend xato formati: {"error": {"code", "message"}}; xabarlar o'zbek tilida. */
export async function request<T>(path: string, init: RequestInit = {}, signal?: AbortSignal): Promise<T> {
  let res: Response;
  const isForm = typeof FormData !== "undefined" && init.body instanceof FormData;
  const headers: Record<string, string> = {
    "x-karvon-csrf": "1",
    ...(isForm ? {} : { "content-type": "application/json" }),
    ...(init.headers as Record<string, string> | undefined),
  };
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, signal, credentials: "include", headers });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "NETWORK", "Server bilan aloqa yo‘q. Internetni tekshirib qayta urinib ko‘ring.");
  }
  if (!res.ok) {
    let code = "ERROR";
    let message = "Xatolik yuz berdi. Keyinroq qayta urinib ko‘ring.";
    try {
      const b = await res.json();
      code = b?.error?.code ?? code;
      message = b?.error?.message ?? message;
    } catch {
      /* JSON emas */
    }
    if (res.status === 401 && code === "UNAUTHORIZED") onUnauthorized?.();
    throw new ApiError(res.status, code, message);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const post = <T>(path: string, body: unknown, signal?: AbortSignal) =>
  request<T>(path, { method: "POST", body: JSON.stringify(body) }, signal);

export const patch = <T>(path: string, body: unknown, signal?: AbortSignal) =>
  request<T>(path, { method: "PATCH", body: JSON.stringify(body) }, signal);

export const del = <T>(path: string, signal?: AbortSignal) =>
  request<T>(path, { method: "DELETE" }, signal);

export const uploadForm = <T>(path: string, formData: FormData, signal?: AbortSignal) =>
  request<T>(path, { method: "POST", body: formData }, signal);

export const contractHtmlUrl = (bookingId: string) =>
  `${API_URL}/api/bookings/${encodeURIComponent(bookingId)}/contract.html`;
