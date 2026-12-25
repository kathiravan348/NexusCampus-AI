import type { DashboardTile, ReportCell, ReportResult } from "@nexus/contracts";
import { formatDate, formatDateTime, formatMoney, formatNumber, useText } from "@nexus/i18n";
import { useMe, useRunReport } from "@nexus/services";
import { Button, SeriesChart } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { resultChart } from "./resultChart";
import { useFieldLabel, useFormatLocale } from "./shared";

/**
 * Runs one report and shows its rows (D263). Nothing runs by itself: each run is recorded. The rows live in this
 * component only and are gone when it closes.
 */
export function RunReport({
  id,
  name,
  chart = "table",
}: {
  readonly id: string;
  readonly name: string;
  /** Drawn above the table when it shows the result rightly. */
  readonly chart?: DashboardTile["chart"];
}) {
  const t = useText();
  const me = useMe();
  const action = useOnlineAction();
  const run = useRunReport();
  const [result, setResult] = useState<ReportResult>();
  if (!me.data?.permissions.includes("m74.reports.run")) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          disabled={action.disabled}
          onClick={() =>
            void action.run(async () => {
              setResult(undefined);
              setResult(await run.mutateAsync(id));
            }, "m74.result.ready")
          }
        >
          {t(action.busy ? "m74.result.running" : "m74.result.show")}
        </Button>
        {result && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            onClick={() => setResult(undefined)}
          >
            {t("m74.result.hide")}
          </Button>
        )}
      </div>
      <ActionResult action={action} />
      {result && <ResultTable result={result} name={name} chart={chart} />}
    </div>
  );
}

export function ResultTable({
  result,
  name,
  chart,
}: {
  readonly result: ReportResult;
  readonly name: string;
  readonly chart: DashboardTile["chart"];
}) {
  const { run, columns, rows } = result;
  const t = useText();
  const { locale, timeZone } = useFormatLocale();
  const label = useFieldLabel();
  const currencyAt = columns.findIndex((column) => column.field === "currency");
  const show = (cell: ReportCell, type: string, row: readonly ReportCell[]): string => {
    if (cell === null) return "–";
    if (typeof cell === "boolean") return t(cell ? "m74.result.yes" : "m74.result.no");
    if (typeof cell === "number") {
      if (type !== "minor_units") return formatNumber(cell, locale);
      const currency = row[currencyAt];
      return typeof currency === "string"
        ? formatMoney(cell, currency, locale)
        : t("m74.value.minorUnits", { value: formatNumber(cell, locale) });
    }
    if (type === "date") return formatDate(cell, { locale });
    return type === "datetime" ? formatDateTime(cell, { locale, timeZone }) : cell;
  };
  if (rows.length === 0) return <p>{t("m74.result.empty")}</p>;
  const total = run.rowCount ?? rows.length;
  const isNumber = (type: string) => type === "integer" || type === "minor_units";
  const drawn = resultChart(result, chart);
  const cellAt = (row: readonly ReportCell[], at: number) =>
    show(row[at] ?? null, columns[at]?.type ?? "string", row);
  return (
    <div className="space-y-2">
      {drawn && (
        <SeriesChart
          kind={drawn.kind}
          label={t("m74.chart.of", { name })}
          points={rows.map((row) => ({
            label: drawn.labelAt.map((at) => cellAt(row, at)).join(" · "),
            value: Number(row[drawn.valueAt]),
            valueText: cellAt(row, drawn.valueAt),
          }))}
        />
      )}
      {!drawn && chart !== "table" && (
        <p className="text-body-sm text-text-secondary">{t("m74.chart.tableOnly")}</p>
      )}
      <div
        role="region"
        aria-label={t("m74.result.of", { name })}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard access for scrollable table
        tabIndex={0}
        className="max-h-96 overflow-auto rounded-md border border-border-default print:max-h-none print:overflow-visible"
      >
        <table className="w-full border-collapse text-body-sm print:table-fixed">
          <thead>
            <tr className="border-b border-border-default">
              {columns.map(({ field, fn, type }) => (
                <th
                  key={`${field}:${fn ?? ""}`}
                  scope="col"
                  className={`p-2 font-semibold ${isNumber(type) ? "text-end" : "text-start"}`}
                >
                  {label(field, fn)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className="border-b border-border-default last:border-b-0">
                {columns.map(({ field, fn, type }, at) => (
                  <td
                    key={`${field}:${fn ?? ""}`}
                    className={`p-2 ${isNumber(type) ? "text-end tabular-nums" : "text-start"}`}
                  >
                    {show(row[at] ?? null, type, row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {total > rows.length && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m74.list.truncated", {
            shown: formatNumber(rows.length, locale),
            total: formatNumber(total, locale),
          })}
        </p>
      )}
    </div>
  );
}
