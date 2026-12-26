import type { FigureSeries, HomeFigures } from "@nexus/contracts";
import { formatDate, formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useHomeFigures } from "@nexus/services";
import { TrendCard } from "@nexus/ui-core";
import { FigureList, useAmount } from "./FigureList";
import { useRuntime } from "./TenantRuntime";

const MONTHLY: ReadonlySet<FigureSeries["code"]> = new Set(["feesMonths"]);

/** The first figures of the viewer's own work (NEX-853). Nothing for people without such a home, e.g. families. */
export function RoleFigures({ trends = false }: { readonly trends?: boolean }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const list = useHomeFigures();
  const amount = useAmount();
  if (list.data === undefined || list.data.homes.length === 0) return null;
  const shown = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = formatDateTime(list.data.generatedAt, { locale: shown, timeZone });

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
          <FigureList figures={figures} />
          {trends && series.length > 0 && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{series.map(trend)}</div>
          )}
        </section>
      ))}
    </>
  );
}
