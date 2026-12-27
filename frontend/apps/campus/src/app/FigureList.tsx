import type { HomeFigure } from "@nexus/contracts";
import {
  formatDate,
  formatMoney,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { FigureCard, type FigureChange } from "@nexus/ui-core";
import { PageLink } from "./PageLink";
import { useRuntime } from "./TenantRuntime";

/** How a figure compares with the one before, and whether more is welcome. */
const BEFORE: Partial<
  Record<HomeFigure["code"], { key: MessageKey; more: "positive" | "negative" }>
> = {
  attendance: { key: "m28.figures.before.day", more: "positive" },
  ownAttendance: { key: "m28.figures.before.day", more: "positive" },
  feesMonth: { key: "m28.figures.before.month", more: "positive" },
};

/** Writes a value in its own unit, for the person's language. */
export function useAmount() {
  const t = useText();
  const { locale } = useRuntime();
  const shown = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return (value: number, { unit, currency }: Pick<HomeFigure, "unit" | "currency">) => {
    if (currency !== null) return formatMoney(value, currency, shown);
    const number = formatNumber(value, shown, { maximumFractionDigits: 1 });
    if (unit === "percent") return t("m28.unit.percent", { value: number });
    return unit === "days" ? t("m28.unit.days", { value }) : number;
  };
}

/** Figure cards; on another page each opens the page behind its number. */
export function FigureList({
  figures,
  linked = true,
}: {
  readonly figures: readonly HomeFigure[];
  /** False on the page the figures lead to. */
  readonly linked?: boolean;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const shown = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const amount = useAmount();

  function change(figure: HomeFigure): FigureChange | undefined {
    const rule = BEFORE[figure.code];
    if (figure.previous === null || rule === undefined) return undefined;
    // Compared as shown, so that "same" is never said about two different texts.
    const before = amount(figure.previous, figure);
    const same = before === amount(figure.value, figure);
    const direction = same ? "flat" : figure.value > figure.previous ? "up" : "down";
    const less = rule.more === "positive" ? "negative" : "positive";
    return {
      direction,
      text: t(rule.key, { direction, value: before }),
      tone: same ? "neutral" : direction === "up" ? rule.more : less,
    };
  }

  return (
    <ul
      className={`grid gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4 ${
        // Amounts of money need the whole width of a phone; the work of the page starts sooner without them.
        linked || figures.some(({ currency }) => currency !== null) ? "grid-cols-1" : "grid-cols-2"
      }`}
    >
      {figures.map((figure) => (
        <li key={figure.code} className="min-w-0">
          <FigureCard
            headingAs="h3"
            label={
              linked ? (
                <PageLink
                  to={figure.href}
                  className="rounded-md text-brand-primary-text underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
                >
                  {t(`m28.figures.name.${figure.code}`)}
                </PageLink>
              ) : (
                t(`m28.figures.name.${figure.code}`)
              )
            }
            value={amount(figure.value, figure)}
            change={change(figure)}
            updated={
              figure.on === null
                ? undefined
                : t("m28.figures.day", { date: formatDate(figure.on, { locale: shown }) })
            }
            incomplete={
              figure.missing > 0 ? t("m28.figures.missing", { count: figure.missing }) : undefined
            }
          />
        </li>
      ))}
    </ul>
  );
}
