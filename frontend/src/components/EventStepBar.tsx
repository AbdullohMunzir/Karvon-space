import { Link } from "react-router-dom";
import { useI18n } from "../state/i18n";
import { IconCheck } from "./Icons";

interface Props {
  step: 1 | 2 | 3;
  venueId?: string | null;
}

export function EventStepBar({ step, venueId }: Props) {
  const { tr } = useI18n();

  const items: Array<{
    num: 1 | 2 | 3;
    title: string;
    hint: string;
    to: string | null;
  }> = [
    {
      num: 1,
      title: tr("Zal tanlash", "Выбор зала", "Pick venue"),
      hint: tr("Hudud, sig‘im va zal", "Регион, зал и вместимость", "City, capacity & hall"),
      to: step > 1 ? "/venues" : null,
    },
    {
      num: 2,
      title: tr("Tadbir konstruktori", "Конструктор события", "Event constructor"),
      hint: tr("Sana, keytering (+ Host), stend, volontyor, pechat, hotel", "Дата, кейтеринг (+ хост), стенды, персонал, отель", "Dates, catering (+ host), booths, staff, print, hotel"),
      to: step === 3 && venueId ? `/venues/${venueId}` : null,
    },
    {
      num: 3,
      title: tr("Yagona smeta va Telegram", "Единая смета и Telegram", "Unified quote & Telegram"),
      hint: tr("QQS bilan smeta, shartnoma va tasdiq", "Смета с НДС, договор и отправка", "VAT quote, contract & dispatch"),
      to: null,
    },
  ];

  return (
    <nav aria-label={tr("Tadbir yaratish bosqichlari", "Этапы создания события", "Event creation steps")} className="mb-5">
      <ol className="grid gap-2.5 sm:grid-cols-3">
        {items.map((item) => {
          const active = item.num === step;
          const done = item.num < step;
          const base = `flex items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition ${
            active
              ? "border-brand bg-peach/75 shadow-xs"
              : done
                ? "border-ok/30 bg-card hover:border-brand/40"
                : "border-line bg-card/65 opacity-75"
          }`;

          const inner = (
            <>
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${
                  active
                    ? "bg-brand text-white"
                    : done
                      ? "bg-ok-bg text-ok"
                      : "bg-sand text-ink2"
                }`}
              >
                {done ? <IconCheck className="h-3.5 w-3.5" /> : item.num}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-bold text-ink">
                  {item.num}. {item.title}
                </span>
                <span className="block truncate text-[11px] text-ink2">{item.hint}</span>
              </span>
            </>
          );

          return (
            <li key={item.num}>
              {item.to ? (
                <Link to={item.to} className={base}>
                  {inner}
                </Link>
              ) : (
                <div aria-current={active ? "step" : undefined} className={base}>
                  {inner}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
