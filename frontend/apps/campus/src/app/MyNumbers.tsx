import type { HomeFigure, MyNumbers as Own } from "@nexus/contracts";
import {
  formatDate,
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useMyNumbers } from "@nexus/services";
import { ChooseNumbers } from "./ChooseNumbers";
import { FigureList, useAmount } from "./FigureList";
import { useRuntime } from "./TenantRuntime";

/** The last weekly summary: one plain sentence for each chosen figure. */
function Week({ week }: { readonly week: NonNullable<Own["week"]> }) {
  const t = useText();
  const { locale } = useRuntime();
  const amount = useAmount();
  const shown = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  function sentence(figure: HomeFigure): string {
    const value = amount(figure.value, figure);
    const before = figure.previous === null ? "" : amount(figure.previous, figure);
    // Compared as shown, so that "same" is never said about two different texts.
    const changed = figure.value > (figure.previous ?? 0) ? "up" : "down";
    const direction = figure.previous === null ? "none" : before === value ? "same" : changed;
    return t("m28.numbers.change", { direction, value, before });
  }

  return (
    <section aria-labelledby="my-week" className="space-y-2">
      <h3 id="my-week" className="text-body font-semibold text-text-primary">
        {t("m28.numbers.week")}
      </h3>
      <p className="text-body-sm text-text-secondary">
        {t("m28.numbers.weekOf", { date: formatDate(week.startsOn, { locale: shown }) })}
      </p>
      <dl className="space-y-1 text-body-sm">
        {week.figures.map((figure) => {
          const name: MessageKey = `m28.figures.name.${figure.code}`;
          return (
            <div key={figure.code} className="flex flex-wrap gap-x-2">
              <dt className="text-text-secondary">{t(name)}</dt>
              <dd className="font-medium text-text-primary">{sentence(figure)}</dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

/** The figures a member of staff chose for their own home (D344). Nothing for people without a choice, e.g. families. */
export function MyNumbers() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const { data, isError } = useMyNumbers();
  if (data === undefined || data.choices.length === 0) return null;
  if (data.codes.length === 0) return <ChooseNumbers own={data} />;
  const shown = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = formatDateTime(data.generatedAt, { locale: shown, timeZone });
  return (
    <section aria-labelledby="my-numbers" className="space-y-3">
      <div className="space-y-1">
        <h2 id="my-numbers" className="text-section-title font-semibold text-text-primary">
          {t("m28.numbers.title")}
        </h2>
        <p className="text-body-sm text-text-secondary">
          <time dateTime={data.generatedAt}>{t("m28.page.asOf", { time })}</time>
          {isError && <span> {t("m28.figures.failed")}</span>}
        </p>
      </div>
      <FigureList figures={data.figures} />
      {data.week && <Week week={data.week} />}
      <ChooseNumbers own={data} />
    </section>
  );
}
