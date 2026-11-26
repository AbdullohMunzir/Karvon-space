/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  // Build: backend Mini App'ni /tg/ ostida xizmat qiladi (tashkilotchi ilovasi / da). Dev server: ildizda
  base: command === "build" ? "/tg/" : "/",
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    // DEV: cloudflared/ngrok kabi tunnel domenlari uchun (Telegram faqat HTTPS ochadi). Productionda ishlatilmaydi.
    allowedHosts: true,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    globals: true,
    css: false,
  },
}));
