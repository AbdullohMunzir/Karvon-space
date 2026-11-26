import { useEffect, useRef } from "react";
import { wsUrl } from "../api";
import { getTg } from "../telegram";

/**
 * Backend hodisalarini tinglaydi (faqat shu hamkorga tegishli hodisalar keladi). Hodisa ma'lumotiga ishonmaymiz: faqat `onChange` chaqiriladi (GET qayta yuklanadi).
 * Ulanish uzilsa 3 soniyada qayta ulanadi; 25 soniyada bir `ping` (proksilar ulanishni yopmasligi uchun).
 */
export function useLiveUpdates(onChange: () => void, enabled = true) {
  const cb = useRef(onChange);
  cb.current = onChange;

  useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let ping: ReturnType<typeof setInterval> | undefined;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    let closed = false;

    const connect = () => {
      ws = new WebSocket(wsUrl());
      ws.onopen = () => {
        // Backend ulanishni faqat tasdiqlangan hamkorga ochadi: birinchi xabar imzolangan Telegram initData (5 soniya ichida)
        const init = getTg()?.initData;
        if (init) ws?.send(JSON.stringify({ type: "auth", init_data: init }));
        else if (import.meta.env.DEV && import.meta.env.VITE_DEV_USER_ID) ws?.send(JSON.stringify({ type: "auth", dev_user_id: Number(import.meta.env.VITE_DEV_USER_ID) }));
        ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send("ping"), 25_000);
      };
      ws.onmessage = (ev) => {
        try { const t = JSON.parse(String(ev.data)).type; if (t === "pong" || t === "ready") return; } catch { /* e'tiborsiz */ }
        clearTimeout(debounce);
        debounce = setTimeout(() => cb.current(), 300);
      };
      ws.onclose = () => {
        clearInterval(ping);
        if (!closed) retry = setTimeout(connect, 3000);
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(retry); clearTimeout(debounce); clearInterval(ping);
      ws?.close();
    };
  }, [enabled]);
}
