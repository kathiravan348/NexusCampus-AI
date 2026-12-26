import type { ReportAnalysis, ReportCell, ReportResult } from "@nexus/contracts";

export interface ComparedLine {
  readonly row: readonly ReportCell[];
  /** False for a line that only the days before have. */
  readonly now: boolean;
  readonly before: readonly ReportCell[] | null;
}

/**
 * Puts each line beside the same line of the days before; lines that only those had come last. Null when there is
 * nothing to compare or when either side is cut off, because a line that is missing would look like a change.
 */
export function compareLines(
  { run, columns, rows }: ReportResult,
  previous: ReportAnalysis["previous"],
): ComparedLine[] | null {
  if (!previous || rows.length !== run.rowCount || previous.rows.length !== previous.rowCount) {
    return null;
  }
  const nameOf = (row: readonly ReportCell[]) =>
    JSON.stringify(row.filter((_, at) => columns[at]?.fn === null));
  const old = new Map(previous.rows.map((row) => [nameOf(row), row]));
  const lines: ComparedLine[] = rows.map((row) => ({
    row,
    now: true,
    before: old.get(nameOf(row)) ?? null,
  }));
  const known = new Set(rows.map(nameOf));
  for (const [name, row] of old) if (!known.has(name)) lines.push({ row, now: false, before: row });
  return lines;
}
