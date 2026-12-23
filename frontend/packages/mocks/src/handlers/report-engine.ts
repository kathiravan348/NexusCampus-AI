import type {
  Dataset,
  ReportAggregate,
  ReportCell,
  ReportDefinition,
  ReportFilter,
  ReportResult,
} from "@nexus/contracts";
import type { BiRow } from "../fixtures/bi-rows";

type Shape = Pick<ReportDefinition, "columns" | "filters" | "groupBy" | "aggregates" | "sort">;

function compare(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  const [left, right] = [String(a), String(b)];
  return left < right ? -1 : left > right ? 1 : 0;
}

function matches(row: BiRow, { field, op, value }: ReportFilter): boolean {
  const cell = row[field] ?? null;
  if (op === "is_null") return cell === null;
  if (cell === null) return false;
  const values: readonly unknown[] = Array.isArray(value) ? value : [value];
  switch (op) {
    case "eq":
      return cell === value;
    case "neq":
      return cell !== value;
    case "in":
      return values.includes(cell);
    case "gte":
      return compare(cell, value) >= 0;
    case "lte":
      return compare(cell, value) <= 0;
    case "between":
      return compare(cell, values[0]) >= 0 && compare(cell, values[1]) <= 0;
  }
}

function total(rows: readonly BiRow[], { field, fn }: ReportAggregate, whole: boolean): ReportCell {
  const cells = rows.map((row) => row[field] ?? null).filter((cell) => cell !== null);
  if (fn === "count") return cells.length;
  const [first] = cells;
  if (first === undefined) return null;
  if (fn === "min" || fn === "max") {
    const sign = fn === "min" ? 1 : -1;
    return cells.reduce((best, cell) => (compare(cell, best) * sign < 0 ? cell : best), first);
  }
  const sum = cells.reduce<number>((all, cell) => all + (typeof cell === "number" ? cell : 0), 0);
  if (fn === "sum") return sum;
  const mean = sum / cells.length;
  return whole ? Math.round(mean) : mean;
}

/**
 * Runs a report over rows the viewer may see (D263). `dataset` holds only the fields open to the viewer. A total of money
 * is always split by currency, so two currencies are never added up.
 */
export function runReport(
  report: Shape,
  dataset: Dataset,
  source: readonly BiRow[],
): Pick<ReportResult, "columns" | "rows"> {
  const typeOf = (key: string) => {
    const field = dataset.fields.find((item) => item.key === key);
    if (!field) throw new Error("A report uses a field that is not open to the viewer");
    return field.type;
  };
  const known = source.filter((row) => report.filters.every((filter) => matches(row, filter)));
  const grouped = report.groupBy.length > 0 || report.aggregates.length > 0;
  const money = report.aggregates.some(
    ({ field, fn }) => fn !== "count" && typeOf(field) === "minor_units",
  );
  const splitByCurrency =
    money &&
    !report.groupBy.includes("currency") &&
    dataset.fields.some(({ key }) => key === "currency");
  const keys = grouped
    ? [...report.groupBy, ...(splitByCurrency ? ["currency"] : [])]
    : report.columns;
  const columns: ReportResult["columns"] = [
    ...keys.map((field) => ({ field, type: typeOf(field), fn: null })),
    ...report.aggregates.map(({ field, fn }) => ({
      field,
      type: fn === "count" ? ("integer" as const) : typeOf(field),
      fn,
    })),
  ];
  const cellsOf = (row: BiRow) => keys.map((key) => row[key] ?? null);
  let rows: ReportCell[][];
  if (grouped) {
    const groups = new Map<string, BiRow[]>();
    for (const row of known) {
      const id = JSON.stringify(cellsOf(row));
      groups.set(id, [...(groups.get(id) ?? []), row]);
    }
    rows = [...groups.values()].map((group) => [
      ...cellsOf(group[0]!),
      ...report.aggregates.map((item) => total(group, item, typeOf(item.field) === "minor_units")),
    ]);
  } else {
    rows = known.map(cellsOf);
  }
  const order = report.sort
    .map(({ field, direction }) => ({
      at: columns.findIndex((column) => column.field === field),
      sign: direction === "asc" ? 1 : -1,
    }))
    .filter(({ at }) => at >= 0);
  rows.sort((a, b) => {
    for (const { at, sign } of order) {
      const result = compare(a[at], b[at]) * sign;
      if (result !== 0) return result;
    }
    return 0;
  });
  return { columns, rows };
}
