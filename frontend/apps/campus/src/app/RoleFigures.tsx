import type { FigureSeries, HomeFigure, HomeFigures } from "@nexus/contracts";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useHomeFigures } from "@nexus/services";
import { FigureCard, TrendCard, type FigureChange } from "@nexus/ui-core";
import { Link } from "react-router";
import { useRuntime } from "./TenantRuntime";

/** How a figure compares with the one before, and whether more is welcome. */
const BEFORE: Partial<
  Record<HomeFigure["code"], { key: MessageKey; more: "positive" | "negative" }>
> = {
  attendance: { key: "m28.figures.before.day", more: "positive" },
  ownAttendance: { key: "m28.figures.before.day", more: "positive" },
  feesMonth: { key: "m28.figures.before.month", more: "positive" },
};
const MONTHLY: ReadonlySet<FigureSeries["code"]> = new Set(["feesMonths"]);

/** The first figures of the viewer's own work (NEX-853). Nothing for people without such a home, e.g. families. */
export function RoleFigures({ trends = false }: { readonly trends?: boolean }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const list = useHomeFigures();
  if (list.data === undefined || list.data.homes.length === 0) return null;
  const shown = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = formatDateTime(list.data.generatedAt, { locale: shown, timeZone });

  function amount(value: number, { unit, currency }: Pick<HomeFigure, "unit" | "currency">) {
    if (currency !== null) return formatMoney(value, currency, shown);
    const number = formatNumber(value, shown, { maximumFractionDigits: 1 });
    if (unit === "percent") return t("m28.unit.percent", { value: number });
    return unit === "days" ? t("m28.unit.days", { value }) : number;
  }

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

  function trend(series: FigureSeries) {
    const monthly = MONTHLY.has(series.code);
    const title = t(`m28.figures.series.${series.code}`);
    const label = (on: string) =>
      monthly
        ? new Intl.DateTimeFormat(shown, {
            month: "short",
            year: "numeric",
            timeZone: "UTC",
          }).format(new Date(`${on}T00:00:00Z`))
        : formatDate(on, { locale: shown });
    return (
      <TrendCard
        key={series.code}
        title={title}
        headingAs="h3"
        chartLabel={title}
        tableLabel={t("m28.figures.table")}
        columns={[
          t(monthly ? "m28.figures.column.month" : "m28.figures.column.day"),
          t("m28.figures.column.value"),
        ]}
        emptyText={t("m28.page.empty")}
        points={series.points.map((point) => ({
          label: label(point.on),
          value: point.value,
          valueText: amount(point.value, series),
        }))}
      />
    );
  }

  return (
    <>
      {list.data.homes.map(({ home, figures, series }: HomeFigures["homes"][number]) => (
        <section key={home} aria-labelledby={`figures-${home}`} className="space-y-3">
          <div className="space-y-1">
            <h2
              id={`figures-${home}`}
              className="text-section-title font-semibold text-text-primary"
            >
              {t(`m28.figures.home.${home}`)}
            </h2>
            <p className="text-body-sm text-text-secondary">
              <time dateTime={list.data.generatedAt}>{t("m28.page.asOf", { time })}</time>
              {list.isError && <span> {t("m28.figures.failed")}</span>}
            </p>
          </div>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {figures.map((figure) => (
              <li key={figure.code} className="min-w-0">
                <FigureCard
                  headingAs="h3"
                  label={
                    <Link
                      to={figure.href}
                      className="rounded-md text-brand-primary-text underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
                    >
                      {t(`m28.figures.name.${figure.code}`)}
                    </Link>
                  }
                  value={amount(figure.value, figure)}
                  change={change(figure)}
                  updated={
                    figure.on === null
                      ? undefined
                      : t("m28.figures.day", { date: formatDate(figure.on, { locale: shown }) })
                  }
                  incomplete={
                    figure.missing > 0
                      ? t("m28.figures.missing", { count: figure.missing })
                      : undefined
                  }
                />
              </li>
            ))}
          </ul>
          {trends && series.length > 0 && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{series.map(trend)}</div>
          )}
        </section>
      ))}
    </>
  );
}
