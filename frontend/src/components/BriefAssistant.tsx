import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { getRegions, parseBrief } from "../api/endpoints";
import type { ParsedBrief } from "../api/types";
import { useAsync } from "../hooks/useAsync";
import { briefHints, catalogParams } from "../lib/brief";
import { dateRange } from "../lib/format";
import { useDraft } from "../state/draft";
import { formatCategoryLabel, useI18n, type Lang } from "../state/i18n";
import { IconArrow, IconCheck, IconWarn } from "./Icons";
import { buttonPrimary, buttonSecondary } from "./Ui";

const EXAMPLES: Record<Lang, string[]> = {
  uz: [
    "16-dekabrdan Farg‘onada 300 kishilik ekspo va forum, 2 kun, 180 ta xona, 20 ta stend, transfer va kofe-breyk kerak",
    "Samarqandda 5-dekabrdan 120 delegatlik konferensiya, 3 kun, 60 ta xona, tarjima kerak",
    "Toshkentdan boshlab Samarqand, Buxoro, Xivaga 10-dekabrdan 40 kishilik korporativ sayohat",
  ],
  ru: [
    "С 16 декабря в Фергане экспо и форум на 300 человек, 2 дня, 180 номеров, 20 стендов, нужен трансфер и кофе-брейк",
    "В Самарканде с 5 декабря конференция на 120 делегатов, 3 дня, 60 номеров, нужен синхронный перевод",
    "Из Ташкента в Самарканд, Бухару и Хиву с 10 декабря корпоративный тур на 40 человек",
  ],
  en: [
    "From Dec 16 in Fergana expo and forum for 300 people, 2 days, 180 rooms, 20 booths, need transfer and coffee break",
    "In Samarkand from Dec 5 conference for 120 delegates, 3 days, 60 rooms, translation needed",
    "From Tashkent to Samarkand, Bukhara, Khiva from Dec 10 corporate retreat for 40 guests",
  ],
};

const MAX = 4000;

const MISSING: Record<string, Record<Lang, string>> = {
  regions: { uz: "hudud", ru: "регион", en: "region" },
  start_day: { uz: "boshlanish sanasi", ru: "дата начала", en: "start date" },
  duration_days: { uz: "davomiylik", ru: "длительность", en: "duration" },
  delegates: { uz: "ishtirokchilar soni", ru: "число участников", en: "delegates" },
  event_format: { uz: "tadbir formati", ru: "формат мероприятия", en: "event format" },
};

/** Tadbirni oddiy matn bilan boshlash: AI faqat parametr ajratadi (narx va bo'sh sana backenddan). Natija filtrlarga o'tadi. */
export function BriefAssistant() {
  const { lang, tr } = useI18n();
  const navigate = useNavigate();
  const { patch } = useDraft();
  const regions = useAsync((s) => getRegions(s), []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ParsedBrief | null>(null);

  const analyze = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await parseBrief(text.trim()));
    } catch (e) {
      setResult(null);
      setError(e instanceof ApiError ? e.message : tr("Xatolik yuz berdi. Qayta urinib ko‘ring.", "Произошла ошибка. Попробуйте снова.", "An error occurred. Please try again."));
    } finally {
      setBusy(false);
    }
  };
  const go = () => {
    if (!result) return;
    patch({ brief: briefHints(result) });
    navigate(`/venues?${catalogParams(result).toString()}`);
  };
  const regionName = (k: string) => regions.data?.items.find((r) => r.key === k)?.name ?? k;

  const daysSuffix = tr("kun", "дн.", "days");
  const rows: [string, string | null][] = result
    ? [
        [tr("Hudud", "Регион", "Region"), result.regions.length ? result.regions.map(regionName).join(" → ") : null],
        [
          tr("Sana", "Дата", "Dates"),
          result.start_day
            ? `${result.duration_days ? dateRange(result.start_day, result.duration_days, lang) : dateRange(result.start_day, 1, lang)}${result.duration_days ? ` (${result.duration_days} ${daysSuffix})` : ""}`
            : result.duration_days
              ? `${result.duration_days} ${daysSuffix}`
              : null,
        ],
        [tr("Ishtirokchilar", "Участники", "Delegates"), result.delegates ? `${result.delegates} ${tr("kishi", "чел.", "guests")}` : null],
        [tr("Xonalar", "Номера", "Rooms"), result.rooms_needed ? `${result.rooms_needed} ${tr("ta", "ном.", "rooms")}` : null],
        [
          tr("Stendlar", "Стенды", "Booths"),
          result.std_booths_3x3 || result.vip_booths_6x3
            ? [
                result.std_booths_3x3 ? `${result.std_booths_3x3} ${tr("ta 3×3", "шт. 3×3", "× 3×3")}` : "",
                result.vip_booths_6x3 ? `${result.vip_booths_6x3} ${tr("ta VIP", "шт. VIP", "× VIP")}` : "",
              ]
                .filter(Boolean)
                .join(" + ")
            : null,
        ],
        [tr("Format", "Формат", "Format"), result.event_format ? formatCategoryLabel(result.event_format, lang) : null],
      ]
    : [];

  const services = result
    ? ([
        result.needs_transfer && tr("Transfer", "Трансфер", "Transfer"),
        result.needs_catering && tr("Keytering", "Кейтеринг", "Catering"),
        result.needs_translation && tr("Tarjima", "Перевод", "Translation"),
      ].filter(Boolean) as string[])
    : [];

  return (
    <section aria-labelledby="brief-title" className="rounded-2xl border border-line bg-card p-5">
      <h2 id="brief-title" className="text-lg font-bold">{tr("Tadbirni matn bilan boshlang", "Опишите мероприятие текстом", "Start your event with a text brief")}</h2>
      <p className="mt-1 text-sm text-ink2">
        {tr(
          "Nima kerakligini oddiy tilda yozing: tizim shahar, sana, odam soni, xona va stendlarni ajratib, mos maydonlarni topadi.",
          "Опишите задачу обычным языком: система извлечёт город, даты, число гостей, номера и стенды, и подберёт площадки.",
          "Describe what you need in plain text: the system extracts city, dates, headcount, rooms, and booths to match venues.",
        )}
      </p>

      <label htmlFor="brief-text" className="sr-only">{tr("Tadbir tavsifi", "Описание мероприятия", "Event brief")}</label>
      <textarea
        id="brief-text"
        value={text}
        maxLength={MAX}
        rows={4}
        onChange={(e) => {
          setText(e.target.value);
          setResult(null);
          setError(null);
        }}
        placeholder={tr(
          "Masalan: 16-dekabrdan Farg‘onada 300 kishilik ekspo va forum, 2 kun, 180 ta xona, 20 ta stend…",
          "Например: с 16 декабря в Фергане экспо и форум на 300 человек, 2 дня, 180 номеров, 20 стендов…",
          "Example: From Dec 16 in Fergana expo and forum for 300 people, 2 days, 180 rooms, 20 booths…",
        )}
        className="mt-3 w-full resize-y rounded-xl border border-line bg-sand p-3 text-sm placeholder:text-ink2"
      />
      <div className="mt-1 flex items-center justify-between text-xs text-ink2">
        <span>{tr("Narx va bo‘sh sanalarni AI o‘ylab topmaydi: ular faqat bazadan olinadi.", "ИИ не придумывает цены и даты: они берутся только из базы.", "AI never invents prices or availability: all figures come from SQL.")}</span>
        <span className="tnum" aria-live="polite">{text.length} / {MAX}</span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={tr("Namunalar", "Примеры", "Examples")}>
        {EXAMPLES[lang].map((ex, i) => (
          <button
            key={i}
            type="button"
            onClick={() => {
              setText(ex);
              setResult(null);
              setError(null);
            }}
            className="min-h-11 max-w-full truncate rounded-xl bg-sand px-3 text-left text-xs font-semibold text-ink2 hover:bg-line"
          >
            {tr(`Namuna ${i + 1}`, `Пример ${i + 1}`, `Sample ${i + 1}`)}
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={analyze} disabled={busy || !text.trim()} className={buttonPrimary}>
          {busy ? tr("Tahlil qilinmoqda…", "Анализ…", "Analyzing…") : tr("Tahlil qilish", "Анализировать", "Analyze")}
        </button>
        {result && (
          <button
            type="button"
            onClick={() => {
              setText("");
              setResult(null);
            }}
            className={buttonSecondary}
          >
            {tr("Tozalash", "Очистить", "Clear")}
          </button>
        )}
      </div>

      {error && <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl bg-bad-bg p-3 text-sm font-semibold text-bad"><IconWarn className="mt-0.5 shrink-0" />{error}</p>}

      {result && (
        <div className="mt-5" aria-live="polite" data-testid="brief-result">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">{tr("Ajratilgan parametrlar", "Извлечённые параметры", "Extracted parameters")}</h3>
            <span className="inline-flex items-center gap-1 rounded-full bg-sand px-2.5 py-1 text-xs font-semibold text-ink2">
              {result.parsed_by === "llm" ? tr("AI tahlili", "Анализ ИИ", "AI parser") : tr("Avtomatik tahlil (qoidalar)", "Автоанализ (правила)", "Rule-based parser")} · <span className="tnum">{Math.round(result.confidence * 100)}%</span>
            </span>
          </div>
          <dl className="mt-3 grid gap-2 sm:grid-cols-2">
            {rows.map(([k, v]) => (
              <div key={k} className={`rounded-xl p-3 ${v ? "bg-sand" : "border border-dashed border-line"}`}>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink2">{k}</dt>
                <dd className={`mt-0.5 text-sm ${v ? "font-semibold" : "text-ink2"}`}>{v ?? tr("aytilmagan", "не указано", "not specified")}</dd>
              </div>
            ))}
          </dl>
          {services.length > 0 && (
            <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-ink2">{tr("Xizmatlar:", "Услуги:", "Services:")}</span>
              {services.map((s) => (
                <span key={s} className="inline-flex items-center gap-1 rounded-full bg-ok-bg px-2.5 py-1 text-xs font-semibold text-ok"><IconCheck />{s}</span>
              ))}
            </p>
          )}
          {result.missing_fields.length > 0 && (
            <p className="mt-3 rounded-xl bg-gold-bg p-3 text-sm text-gold">
              {tr("Aytilmagan:", "Не указано:", "Missing:")} <b>{result.missing_fields.map((f) => MISSING[f]?.[lang] ?? f).join(", ")}</b>.{" "}
              {tr("Buni keyingi qadamda o‘zingiz tanlaysiz (tizim taxmin qilmaydi).", "Вы выберете это на следующем шаге (система не угадывает).", "You will select these on the next step.")}
            </p>
          )}
          {result.warnings.map((w) => <p key={w} className="mt-2 rounded-xl bg-gold-bg p-3 text-sm text-gold">{w}</p>)}
          {result.regions.length > 1 && (
            <p className="mt-2 text-xs text-ink2">
              {tr(
                `Bir nechta hudud aytilgan: hozircha birinchisi (${regionName(result.regions[0])}) bo‘yicha qidiriladi.`,
                `Указано несколько регионов: пока показан первый (${regionName(result.regions[0])}).`,
                `Multiple regions mentioned: filtering by the first (${regionName(result.regions[0])}).`,
              )}
            </p>
          )}
          <button type="button" onClick={go} className={`${buttonPrimary} mt-4`}>
            {tr("Mos maydonlarni ko‘rish", "Показать подходящие площадки", "View matching venues")} <IconArrow />
          </button>
        </div>
      )}
    </section>
  );
}
