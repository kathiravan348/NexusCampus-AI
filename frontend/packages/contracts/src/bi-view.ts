import { z } from "zod";
import {
  FieldKeySchema,
  ReportResultSchema,
  REPORT_RESULT_ROWS,
  type Dataset,
  type ReportDefinition,
} from "./bi";
import { IsoDateSchema } from "./common";

/** Looking at a report (NEX-859): its dates put together, the days before it, and the rows behind one line. */
export const ReportPeriodSchema = z.enum(["day", "week", "month"]);
export type ReportPeriod = z.infer<typeof ReportPeriodSchema>;

/** `compare` needs a report with totals whose filters have a first and a last day. */
export const ReportAnalysisInputSchema = z.strictObject({
  by: ReportPeriodSchema.default("day"),
  compare: z.boolean().default(false),
});
export type ReportAnalysisInput = z.infer<typeof ReportAnalysisInputSchema>;

const CellSchema = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);

/** One line of a grouped report: the value of each field that names it. */
export const ReportRowsInputSchema = z.strictObject({
  by: ReportPeriodSchema.default("day"),
  keys: z.array(z.strictObject({ field: FieldKeySchema, value: CellSchema })).max(20),
});
export type ReportRowsInput = z.infer<typeof ReportRowsInputSchema>;

export const ReportAnalysisSchema = ReportResultSchema.safeExtend({
  by: ReportPeriodSchema,
  /** First days of the periods that are not over or that the filters cut. */
  incomplete: z.array(IsoDateSchema),
  /** The report runs up to today or later, so its last days can still change. */
  unfinished: z.boolean(),
  /** The same length of days just before, with dates moved forward so that its lines match. */
  previous: z
    .strictObject({
      firstDay: IsoDateSchema,
      lastDay: IsoDateSchema,
      rowCount: z.number().int().nonnegative(),
      rows: z.array(z.array(CellSchema)).max(REPORT_RESULT_ROWS),
    })
    .nullable(),
});
export type ReportAnalysis = z.infer<typeof ReportAnalysisSchema>;

type Shape = Pick<ReportDefinition, "filters" | "groupBy" | "aggregates">;
const DAY_MS = 86_400_000;
const MOST_DAYS = 3660;
const isDay = (value: unknown): value is string => IsoDateSchema.safeParse(value).success;

export const moveDay = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

/** The first and the last day that the filters of a report leave. */
export function reportLimits({ filters }: Pick<Shape, "filters">) {
  const first: string[] = [];
  const last: string[] = [];
  for (const { field, op, value } of filters) {
    if (field !== "date") continue;
    const ends: readonly unknown[] = Array.isArray(value) ? value : [value, value];
    if ((op === "gte" || op === "eq" || op === "between") && isDay(ends[0])) first.push(ends[0]);
    if ((op === "lte" || op === "eq" || op === "between") && isDay(ends[1])) last.push(ends[1]);
  }
  return { first: first.sort().at(-1) ?? null, last: last.sort()[0] ?? null };
}

/** How many days a report covers, or null when it cannot be compared with the days before. */
export function comparedDays(report: Shape): number | null {
  const { first, last } = reportLimits(report);
  if (report.aggregates.length === 0 || first === null || last === null) return null;
  const days = (Date.parse(last) - Date.parse(first)) / DAY_MS + 1;
  // Days before year 1 do not exist.
  const tooEarly = Date.parse(first) - days * DAY_MS < Date.parse("0001-01-01");
  return days > 0 && days <= MOST_DAYS && !tooEarly ? days : null;
}

/** A week starts on Monday. */
export function periodStart(day: string, by: ReportPeriod): string {
  if (by === "month") return `${day.slice(0, 8)}01`;
  return by === "week" ? moveDay(day, -((new Date(day).getUTCDay() + 6) % 7)) : day;
}

export function periodEnd(start: string, by: ReportPeriod): string {
  if (by !== "month") return moveDay(start, by === "week" ? 6 : 0);
  return moveDay(periodStart(moveDay(periodStart(start, "month"), 32), "month"), -1);
}

/** The fields that name one line of a grouped report. A total of money is always split by currency. */
export function lineKeys(
  { groupBy, aggregates }: Pick<Shape, "groupBy" | "aggregates">,
  { fields }: Pick<Dataset, "fields">,
): string[] {
  const money = aggregates.some(
    ({ field, fn }) =>
      fn !== "count" && fields.find(({ key }) => key === field)?.type === "minor_units",
  );
  const split =
    money && !groupBy.includes("currency") && fields.some(({ key }) => key === "currency");
  return [...groupBy, ...(split ? ["currency"] : [])];
}
