import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Lang = "uz" | "ru" | "en";

const STORAGE_KEY = "karvon.lang.v1";

export function getStoredLang(): Lang {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === "uz" || v === "ru" || v === "en") return v;
  } catch {
    /* ignore */
  }
  return "uz";
}

interface I18nCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  tr: (uz: string, ru: string, en: string) => string;
}

const I18nContext = createContext<I18nCtx>({
  lang: "uz",
  setLang: () => {},
  tr: (uz) => uz,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(getStoredLang);

  useEffect(() => {
    try {
      document.documentElement.lang = lang;
    } catch {
      /* ignore */
    }
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
      document.documentElement.lang = next;
    } catch {
      /* ignore */
    }
  }, []);

  const tr = useCallback(
    (uz: string, ru: string, en: string) => (lang === "ru" ? ru : lang === "en" ? en : uz),
    [lang],
  );

  const value = useMemo(() => ({ lang, setLang, tr }), [lang, setLang, tr]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}

const FORMAT_LABELS: Record<string, Record<Lang, string>> = {
  "Konferensiya & Forum": {
    uz: "Konferensiya & Forum",
    ru: "Конференция и форум",
    en: "Conference & Forum",
  },
  "Ko‘rgazma & Ekspo": {
    uz: "Ko‘rgazma & Ekspo",
    ru: "Выставка и Экспо",
    en: "Exhibition & Expo",
  },
  "Korporativ Sayohat & Retret": {
    uz: "Korporativ Retret",
    ru: "Корпоративный ретрит",
    en: "Corporate Retreat",
  },
  Keytering: {
    uz: "Keytering",
    ru: "Кейтеринг",
    en: "Catering",
  },
  Transport: {
    uz: "Transport",
    ru: "Транспорт",
    en: "Transport",
  },
  "Transfer & Keytering": {
    uz: "Transfer & Keytering",
    ru: "Трансфер и кейтеринг",
    en: "Transfer & Catering",
  },
};

export function formatCategoryLabel(value: string, lang: Lang): string {
  return FORMAT_LABELS[value]?.[lang] ?? value;
}

export function LangSwitcher({ compact = false }: { compact?: boolean }) {
  const { lang, setLang } = useI18n();
  const langs: Array<{ id: Lang; label: string; title: string }> = [
    { id: "uz", label: "UZ", title: "O‘zbekcha" },
    { id: "ru", label: "RU", title: "Русский" },
    { id: "en", label: "EN", title: "English" },
  ];

  return (
    <div
      role="group"
      aria-label="Tilni tanlash / Выбор языка / Language"
      className={`inline-flex items-center rounded-xl border border-line bg-page p-0.5 ${compact ? "" : ""}`}
    >
      {langs.map((item) => {
        const active = lang === item.id;
        return (
          <button
            key={item.id}
            type="button"
            title={item.title}
            aria-pressed={active}
            onClick={() => setLang(item.id)}
            className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
              active
                ? "bg-espresso text-white shadow-xs"
                : "text-ink2 hover:bg-sand hover:text-ink"
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
