import { useEffect, useState } from "react";
import { quoteExtras } from "../api/endpoints";
import type { EventExtrasQuote, PolygraphyConfig } from "../api/types";
import { formatInt, formatUZS } from "../lib/format";
import { useI18n } from "../state/i18n";
import { Badge, Card } from "./Ui";

export function suggestVolunteerCount(capacity: number, expoBooths = 0): number {
  if (capacity <= 150 && expoBooths === 0) return 4;
  if (capacity <= 400 && expoBooths <= 6) return 8;
  if (capacity <= 1000 || expoBooths > 6) return 12;
  return 16;
}

export function suggestDelegatePacks(capacity: number): number {
  const half = Math.max(50, Math.min(500, Math.floor(capacity / 2)));
  return Math.floor((half + 25) / 50) * 50;
}

export const EMPTY_POLYGRAPHY: PolygraphyConfig = {
  banner_count: 0,
  rollup_count: 0,
  x_stand_count: 0,
  delegate_pack_count: 0,
};

interface Props {
  venueId: string;
  capacity: number;
  durationDays: number;
  expoBoothsCount: number;
  volunteersCount: number;
  polygraphy: PolygraphyConfig | null;
  onChangeVolunteers: (count: number) => void;
  onChangePolygraphy: (cfg: PolygraphyConfig | null) => void;
  onResult: (q: EventExtrasQuote | null) => void;
}

export function EventExtrasWidget({
  venueId,
  capacity,
  durationDays,
  expoBoothsCount,
  volunteersCount,
  polygraphy,
  onChangeVolunteers,
  onChangePolygraphy,
  onResult,
}: Props) {
  const { lang, tr } = useI18n();
  const [quote, setQuote] = useState<EventExtrasQuote | null>(null);

  const recVolunteers = quote?.recommended_volunteers ?? suggestVolunteerCount(capacity, expoBoothsCount);
  const recPacks = quote?.recommended_delegate_packs ?? suggestDelegatePacks(capacity);

  const volunteersOn = volunteersCount > 0;
  const polyOn = polygraphy !== null;

  useEffect(() => {
    if (!volunteersOn && !polyOn) {
      setQuote(null);
      onResult(null);
      return;
    }
    const ctrl = new AbortController();
    quoteExtras(
      {
        venue_id: venueId,
        duration_days: durationDays,
        expo_booths_count: expoBoothsCount,
        volunteers_count: volunteersCount,
        banner_count: polygraphy?.banner_count ?? 0,
        rollup_count: polygraphy?.rollup_count ?? 0,
        x_stand_count: polygraphy?.x_stand_count ?? 0,
        delegate_pack_count: polygraphy?.delegate_pack_count ?? 0,
      },
      ctrl.signal,
    )
      .then((res) => {
        setQuote(res);
        onResult(res);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setQuote(null);
          onResult(null);
        }
      });
    return () => ctrl.abort();
  }, [
    venueId,
    durationDays,
    expoBoothsCount,
    volunteersOn,
    polyOn,
    volunteersCount,
    polygraphy?.banner_count,
    polygraphy?.rollup_count,
    polygraphy?.x_stand_count,
    polygraphy?.delegate_pack_count,
    onResult,
  ]);

  const toggleVolunteers = (need: boolean) => {
    onChangeVolunteers(need ? recVolunteers : 0);
  };

  const togglePolygraphy = (need: boolean) => {
    if (!need) {
      onChangePolygraphy(null);
      return;
    }
    onChangePolygraphy({
      banner_count: 1,
      rollup_count: 2,
      x_stand_count: 2,
      delegate_pack_count: recPacks,
    });
  };

  const updatePolyField = (field: keyof PolygraphyConfig, nextVal: number) => {
    const base = polygraphy ?? EMPTY_POLYGRAPHY;
    const clamped = Math.max(0, nextVal);
    onChangePolygraphy({ ...base, [field]: clamped });
  };

  const unit = quote?.unit_prices ?? {
    volunteer_per_day: 350_000,
    banner: 1_800_000,
    rollup: 450_000,
    x_stand: 220_000,
    delegate_pack: 85_000,
  };

  const polyRows: Array<{
    key: keyof PolygraphyConfig;
    title: string;
    hint: string;
    price: number;
    step: number;
  }> = [
    {
      key: "banner_count",
      title: tr("Press-wall / Sahna banneri", "Press-wall / Баннер сцены", "Press-wall / Stage banner"),
      hint: tr("3×6 m pechat + karkas montaj", "3×6 м печать + монтаж", "3×6 m print + frame setup"),
      price: unit.banner,
      step: 1,
    },
    {
      key: "rollup_count",
      title: tr("Roll-up stend (85×200)", "Roll-up стенд (85×200)", "Roll-up stand (85×200)"),
      hint: tr("Kirish foyesi va homiylar zonasi", "Фойе и зона спонсоров", "Lobby & sponsor zone"),
      price: unit.rollup,
      step: 1,
    },
    {
      key: "x_stand_count",
      title: tr("X-stend («Pauk»)", "X-стенд («Паук»)", "X-banner stand"),
      hint: tr("Zal yo‘nalish va dastur jadvali", "Навигация и расписание", "Navigation & agenda display"),
      price: unit.x_stand,
      step: 1,
    },
    {
      key: "delegate_pack_count",
      title: tr("Delegat payoki (Welcome-pack)", "Набор делегата (Welcome-pack)", "Delegate pack (Welcome-pack)"),
      hint: tr("Beyjik, lenta, buklet, bloknot va ruchka", "Бейдж, лента, буклет, блокнот и ручка", "Badge, lanyard, booklet, notebook & pen"),
      price: unit.delegate_pack,
      step: 10,
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold">
                {tr("Zal ichida volontyorlar kerakmi?", "Нужны ли волонтёры в зале?", "Need event volunteers in the hall?")}
              </h2>
              <Badge tone="gold">{tr("Tavsiya", "Рекомендуем", "Suggested")}: {recVolunteers} {tr("kishi", "чел.", "staff")}</Badge>
            </div>
            <p className="mt-0.5 text-xs text-ink2">
              {tr(
                "Registratsiya, zallarga yo‘naltirish va spikerlarga mikrofon uzatish — xususiy volontyorlar tashkilotiga alohida so‘rov yuboriladi (transport hostidan alohida).",
                "Регистрация, навигация и помощь спикерам — отдельный запрос волонтёрскому агентству (отдельно от хоста трансфера).",
                "Check-in, hall navigation, and speaker assistance — dispatches separately to our volunteer agency (distinct from transport host).",
              )}
            </p>
          </div>
          <div
            role="group"
            aria-label={tr("Volontyorlar kerakmi", "Нужны ли волонтёры", "Volunteers toggle")}
            className="flex items-center gap-1 rounded-xl bg-sand p-1"
          >
            <button
              type="button"
              aria-pressed={!volunteersOn}
              onClick={() => toggleVolunteers(false)}
              className={`min-h-10 rounded-lg px-3.5 text-xs font-semibold ${!volunteersOn ? "bg-card text-ink shadow-sm" : "text-ink2"}`}
            >
              {tr("Yo‘q", "Нет", "No")}
            </button>
            <button
              type="button"
              aria-pressed={volunteersOn}
              onClick={() => toggleVolunteers(true)}
              className={`min-h-10 rounded-lg px-3.5 text-xs font-semibold ${volunteersOn ? "bg-brand text-white shadow-sm" : "text-ink2"}`}
            >
              {tr("Ha, volontyorlar kerak", "Да, добавить волонтёров", "Yes, add volunteers")}
            </button>
          </div>
        </div>

        {volunteersOn && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-line pt-4">
            <div>
              <p className="text-xs font-semibold text-ink2">
                {tr(
                  `${formatInt(capacity)} kishilik zal uchun tavsiya: ${recVolunteers} ta`,
                  `Рекомендация для зала на ${formatInt(capacity)} чел.: ${recVolunteers}`,
                  `Recommended for ${formatInt(capacity)}-seat venue: ${recVolunteers}`,
                )}
                {volunteersCount !== recVolunteers && (
                  <button
                    type="button"
                    onClick={() => onChangeVolunteers(recVolunteers)}
                    className="ml-2 font-semibold text-brand hover:underline"
                  >
                    {tr("Tavsiyaga qaytarish", "Сбросить к рекомендации", "Use recommended")}
                  </button>
                )}
              </p>
              <p className="mt-1 text-xs text-ink2">
                {formatUZS(unit.volunteer_per_day, lang)} / {tr("kishi / kun", "чел. / день", "person / day")} ·{" "}
                <span className="font-medium text-ink">Karvon Volunteers Agency</span>
              </p>
            </div>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={tr("Volontyorlar sonini kamaytirish", "Уменьшить число волонтёров", "Decrease volunteers")}
                  onClick={() => onChangeVolunteers(Math.max(1, volunteersCount - 1))}
                  className="min-h-10 min-w-10 rounded-xl border border-line bg-page font-bold text-ink hover:border-copper/60"
                >
                  −
                </button>
                <span className="tnum min-w-[3.2rem] text-center text-sm font-bold" data-testid="volunteers-count">
                  {volunteersCount} {tr("ta", "шт.", "")}
                </span>
                <button
                  type="button"
                  aria-label={tr("Volontyorlar sonini oshirish", "Увеличить число волонтёров", "Increase volunteers")}
                  onClick={() => onChangeVolunteers(Math.min(200, volunteersCount + 1))}
                  className="min-h-10 min-w-10 rounded-xl border border-line bg-page font-bold text-ink hover:border-copper/60"
                >
                  +
                </button>
              </div>
              {quote && (
                <div className="text-right">
                  <p className="text-[11px] uppercase text-ink2">{durationDays} {tr("kun", "дн.", "day(s)")}</p>
                  <p className="tnum text-sm font-bold text-brand">{formatUZS(quote.volunteers_cost, lang)}</p>
                </div>
              )}
            </div>
          </div>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold">
              {tr("Poligrafiya va delegat payoklari kerakmi?", "Нужны ли полиграфия и наборы делегата?", "Need event print & delegate welcome packs?")}
            </h2>
            <p className="mt-0.5 text-xs text-ink2">
              {tr(
                "Banner (press-wall), Roll-up, X-stend («pauk») va delegat to‘plamlari («payok»: beyjik, lenta, buklet) — bosmaxona hamkoriga zayavka ketadi.",
                "Пресс-вол, Roll-up, X-стенды («паук») и пакеты делегатов (бейдж, лента, буклет) — отдельный заказ в типографию.",
                "Press-wall banner, Roll-ups, X-stands, and delegate welcome packs (badge, lanyard, booklet) — dispatched to our print partner.",
              )}
            </p>
          </div>
          <div
            role="group"
            aria-label={tr("Poligrafiya kerakmi", "Нужна ли полиграфия", "Polygraphy toggle")}
            className="flex items-center gap-1 rounded-xl bg-sand p-1"
          >
            <button
              type="button"
              aria-pressed={!polyOn}
              onClick={() => togglePolygraphy(false)}
              className={`min-h-10 rounded-lg px-3.5 text-xs font-semibold ${!polyOn ? "bg-card text-ink shadow-sm" : "text-ink2"}`}
            >
              {tr("Yo‘q", "Нет", "No")}
            </button>
            <button
              type="button"
              aria-pressed={polyOn}
              onClick={() => togglePolygraphy(true)}
              className={`min-h-10 rounded-lg px-3.5 text-xs font-semibold ${polyOn ? "bg-brand text-white shadow-sm" : "text-ink2"}`}
            >
              {tr("Ha, poligrafiya kerak", "Да, добавить полиграфию", "Yes, add print & packs")}
            </button>
          </div>
        </div>

        {polyOn && polygraphy && (
          <div className="mt-4 space-y-3 border-t border-line pt-4">
            <div className="grid gap-2.5 sm:grid-cols-2">
              {polyRows.map((row) => {
                const count = polygraphy[row.key];
                return (
                  <div key={row.key} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-page p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink">{row.title}</p>
                      <p className="text-[11px] text-ink2">{row.hint}</p>
                      <p className="tnum mt-1 text-xs font-semibold text-brand">
                        {formatUZS(row.price, lang)} / {tr("dona", "шт.", "pc")}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`${row.title} −`}
                        onClick={() => updatePolyField(row.key, count - row.step)}
                        className="min-h-9 min-w-9 rounded-lg border border-line bg-card text-sm font-bold hover:border-copper/60"
                      >
                        −
                      </button>
                      <span className="tnum min-w-[2.4rem] text-center text-sm font-bold" data-testid={`poly-${row.key}`}>
                        {count}
                      </span>
                      <button
                        type="button"
                        aria-label={`${row.title} +`}
                        onClick={() => updatePolyField(row.key, count + row.step)}
                        className="min-h-9 min-w-9 rounded-lg border border-line bg-card text-sm font-bold hover:border-copper/60"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink2">
              <span>
                Karvon Print &amp; Polygraphy Studio · Telegram ·{" "}
                <button
                  type="button"
                  onClick={() => updatePolyField("delegate_pack_count", recPacks)}
                  className="font-semibold text-brand hover:underline"
                >
                  {tr(`Tavsiya payok: ${recPacks} ta`, `Реком. наборы: ${recPacks}`, `Suggested packs: ${recPacks}`)}
                </button>
              </span>
              {quote && (
                <span className="tnum text-sm font-bold text-brand">
                  {tr("Poligrafiya jami", "Итого полиграфия", "Print total")}: {formatUZS(quote.polygraphy_cost, lang)}
                </span>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
