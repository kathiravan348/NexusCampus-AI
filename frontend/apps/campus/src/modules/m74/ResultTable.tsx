import type { DashboardTile, ReportAnalysis, ReportCell, ReportResult } from "@nexus/contracts";
import { formatDate, formatNumber, useText } from "@nexus/i18n";
import { Badge, SeriesChart } from "@nexus/ui-core";
import { compareLines } from "./compareLines";
import { resultChart, trendChart } from "./resultChart";
import { useFieldLabel, useFormatLocale } from "./shared";
import { isNumber, useCellText } from "./useCellText";

export interface OpenedLine {
  readonly name: string;
  readonly keys: { field: string; value: ReportCell }[];
}

/** The rows of a report, with a chart where one is right, the days before beside them, and numbers that open. */
export function ResultTable({
  result,
  name,
  chart,
  view,
  onOpen,
}: {
  readonly result: ReportResult;
  readonly name: string;
  readonly chart: DashboardTile["chart"];
  readonly view?: ReportAnalysis;
  /** Opens the rows behind a line. */
  readonly onOpen?: (line: OpenedLine) => void;
}) {
  const { run, columns, rows } = result;
  const t = useText();
  const { locale } = useFormatLocale();
  const label = useFieldLabel();
  const show = useCellText(columns, view?.by);
  const lines = compareLines(result, view?.previous ?? null);
  const total = run.rowCount ?? rows.length;
  const day = (date: string) => formatDate(date, { locale });
  const drawn = resultChart(result, chart) ?? (view ? trendChart(result, chart) : null);
  const incomplete = new Set(view?.incomplete);
  const lineName = (row: readonly ReportCell[]) =>
    columns
      .flatMap(({ fn }, at) => (fn === null ? [show(row[at] ?? null, at, row)] : []))
      .join(" · ") || t("m74.rows.all");
  const notes = (
    <>
      {view?.previous && (
        <p className="text-body-sm text-text-secondary">
          {t("m74.view.compared", {
            from: day(view.previous.firstDay),
            to: day(view.previous.lastDay),
          })}
        </p>
      )}
      {view?.previous && !lines && <p role="status">{t("m74.view.tooLong")}</p>}
      {view?.unfinished && (
        <p className="text-body-sm text-text-secondary">{t("m74.view.unfinished")}</p>
      )}
    </>
  );
  if (rows.length === 0 && !lines?.length) {
    return (
      <div className="space-y-2">
        <p>{t("m74.result.empty")}</p>
        {notes}
      </div>
    );
  }
  const shown = lines ?? rows.map((row) => ({ row, now: true, before: null }));
  const points = rows.map((row) => ({
    at: row[drawn?.labelAt[0] ?? 0],
    label: (drawn?.labelAt ?? []).map((at) => show(row[at] ?? null, at, row)).join(" · "),
    value: Number(row[drawn?.valueAt ?? 0]),
    valueText: show(row[drawn?.valueAt ?? 0] ?? null, drawn?.valueAt ?? 0, row),
  }));
  if (drawn?.byDate) points.sort((a, b) => (String(a.at) < String(b.at) ? -1 : 1));
  const cellClass = (type: string) =>
    `p-2 ${isNumber(type) ? "text-end tabular-nums" : "text-start"}`;
  return (
    <div className="space-y-2">
      {drawn && (
        <SeriesChart
          kind={drawn.kind}
          label={t("m74.chart.of", { name })}
          points={points.map(({ label: text, value, valueText }) => ({
            label: text,
            value,
            valueText,
          }))}
        />
      )}
      {!drawn && chart !== "table" && (
        <p className="text-body-sm text-text-secondary">{t("m74.chart.tableOnly")}</p>
      )}
      {notes}
      {onOpen && <p className="text-body-sm text-text-secondary">{t("m74.rows.hint")}</p>}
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
              {columns.flatMap(({ field, fn, type }) => {
                const text = label(field, fn);
                const compared = lines && fn !== null && isNumber(type);
                return [
                  text,
                  ...(compared
                    ? [t("m74.view.before", { field: text }), t("m74.view.change", { field: text })]
                    : []),
                ].map((heading) => (
                  <th
                    key={heading}
                    scope="col"
                    className={`p-2 font-semibold ${isNumber(type) ? "text-end" : "text-start"}`}
                  >
                    {heading}
                  </th>
                ));
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ row, now, before }, index) => (
              <tr key={index} className="border-b border-border-default last:border-b-0">
                {columns.flatMap(({ field, fn, type }, at) => {
                  const cell = now || fn === null ? (row[at] ?? null) : null;
                  const text = show(cell, at, row);
                  const main = (
                    <td key={at} className={cellClass(type)}>
                      {onOpen && now && fn !== null && typeof cell === "number" ? (
                        <button
                          type="button"
                          aria-label={t("m74.rows.open", { value: text })}
                          className="min-h-11 min-w-11 text-end text-brand-primary-text underline"
                          onClick={() =>
                            onOpen({
                              name: lineName(row),
                              keys: columns.flatMap((column, key) =>
                                column.fn === null
                                  ? [{ field: column.field, value: row[key] ?? null }]
                                  : [],
                              ),
                            })
                          }
                        >
                          {text}
                        </button>
                      ) : (
                        text
                      )}
                      {now &&
                        field === "date" &&
                        fn === null &&
                        typeof cell === "string" &&
                        incomplete.has(cell) && (
                          <Badge className="ms-2">{t("m74.view.incomplete")}</Badge>
                        )}
                    </td>
                  );
                  if (!lines || fn === null || !isNumber(type)) return [main];
                  const old = before?.[at] ?? null;
                  const change =
                    typeof cell === "number" && typeof old === "number" ? cell - old : null;
                  return [
                    main,
                    <td key={`${at}b`} className={cellClass(type)}>
                      {show(old, at, row)}
                    </td>,
                    <td key={`${at}c`} className={cellClass(type)}>
                      {change !== null && change > 0 ? "+" : ""}
                      {show(change, at, row)}
                    </td>,
                  ];
                })}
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
