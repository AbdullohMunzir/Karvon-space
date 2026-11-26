import { useEffect, useRef } from "react";
import { API_URL } from "../api/client";

const wsUrl = () => (API_URL ? API_URL.replace(/^http/, "ws") : `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}`) + "/api/ws/updates";

/**
 * Backend hodisalarini tinglaydi (faqat shu foydalanuvchining bronlari va ochiq kalendar hodisalari keladi).
 * Hodisa ma'lumotiga ishonmaymiz: faqat `onChange` chaqiriladi (GET qayta yuklanadi). Uzilsa 3 soniyada qayta ulanadi.
 * Kirish sessiya cookie'si bilan (brauzer WebSocket ulanishiga uni o'zi qo'shadi).
 */
export function useLiveUpdates(onChange: () => void, enabled = true) {
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket | null = null, closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined, ping: ReturnType<typeof setInterval> | undefined, debounce: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      ws = new WebSocket(wsUrl());
      ws.onopen = () => { ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send("ping"), 25_000); };
      ws.onmessage = (e) => {
        try { const t = JSON.parse(String(e.data)).type; if (t === "pong" || t === "ready") return; } catch { /* e'tiborsiz */ }
        clearTimeout(debounce);
        debounce = setTimeout(() => cb.current(), 300);
      };
      ws.onclose = () => { clearInterval(ping); if (!closed) retry = setTimeout(connect, 3000); };
    };
    connect();
    return () => { closed = true; clearTimeout(retry); clearTimeout(debounce); clearInterval(ping); ws?.close(); };
  }, [enabled]);
}
