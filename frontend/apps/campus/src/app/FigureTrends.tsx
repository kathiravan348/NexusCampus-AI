import type { FigureSeries } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { TrendCard } from "@nexus/ui-core";
import { useAmount } from "./FigureList";
import { useRuntime } from "./TenantRuntime";

const MONTHLY: ReadonlySet<FigureSeries["code"]> = new Set(["feesMonths"]);

/** Figures over time, each with a table of its numbers. */
export function FigureTrends({ series }: { readonly series: readonly FigureSeries[] }) {
  const t = useText();
  const { locale } = useRuntime();
  const amount = useAmount();
  const shown = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const label = (on: string, monthly: boolean) =>
    monthly
      ? new Intl.DateTimeFormat(shown, {
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(`${on}T00:00:00Z`))
      : formatDate(on, { locale: shown });
  if (series.length === 0) return null;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {series.map((line) => {
        const monthly = MONTHLY.has(line.code);
        const title = t(`m28.figures.series.${line.code}`);
        return (
          <TrendCard
            key={line.code}
            title={title}
            headingAs="h3"
            chartLabel={title}
            tableLabel={t("m28.figures.table")}
            columns={[
              t(monthly ? "m28.figures.column.month" : "m28.figures.column.day"),
              t("m28.figures.column.value"),
            ]}
            emptyText={t("m28.page.empty")}
            points={line.points.map((point) => ({
              label: label(point.on, monthly),
              value: point.value,
              valueText: amount(point.value, line),
            }))}
          />
        );
      })}
    </div>
  );
}
