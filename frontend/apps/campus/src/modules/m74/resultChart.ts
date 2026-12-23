import type { DashboardTile, ReportResult } from "@nexus/contracts";
import { PIE_PARTS, type ChartKind } from "@nexus/ui-core";

const MOST_ROWS = { bar: 30, line: 366, pie: PIE_PARTS, kpi: 1 } as const satisfies Record<
  ChartKind,
  number
>;

export interface ResultChart {
  readonly kind: ChartKind;
  /** Columns that name a row. */
  readonly labelAt: readonly number[];
  readonly valueAt: number;
}

const isNumber = (type: string) => type === "integer" || type === "minor_units";

/** How to draw a result, or null when a chart would show it wrongly; then the table alone is right (D267). */
export function resultChart(
  { run, columns, rows }: ReportResult,
  chart: DashboardTile["chart"],
): ResultChart | null {
  if (chart === "table" || rows.length === 0) return null;
  if (rows.length > MOST_ROWS[chart] || rows.length !== run.rowCount) return null;
  const total = columns.findIndex(({ fn, type }) => fn !== null && isNumber(type));
  const valueAt = total >= 0 ? total : columns.findIndex(({ type }) => isNumber(type));
  if (valueAt < 0) return null;
  const values = rows.map((row) => row[valueAt]);
  if (!values.every((value) => typeof value === "number" && value >= 0)) return null;
  const currencyAt = columns.findIndex(({ field }) => field === "currency");
  if (
    columns[valueAt]?.type === "minor_units" &&
    currencyAt >= 0 &&
    new Set(rows.map((row) => row[currencyAt])).size > 1
  ) {
    return null;
  }
  const labelAt = columns.flatMap(({ fn }, at) =>
    fn === null && at !== valueAt && at !== currencyAt ? [at] : [],
  );
  return { kind: chart, labelAt, valueAt };
}
