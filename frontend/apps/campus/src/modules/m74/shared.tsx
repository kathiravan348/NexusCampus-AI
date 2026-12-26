import type { Dataset, ReportAggregate, ReportDefinition, ReportFilter } from "@nexus/contracts";
import {
  formatDate,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useReportDatasets, useReportDefinitions } from "@nexus/services";
import { useRuntime } from "../../app/TenantRuntime";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-4";

/** Plain names of the fields in the current data sources; any other field shows its key. */
const FIELD_KEY: Readonly<Record<string, MessageKey>> = {
  date: "m74.field.date",
  classGroup: "m74.field.classGroup",
  attendedCount: "m74.field.attendedCount",
  learnerCount: "m74.field.learnerCount",
  learnerDisplayName: "m74.field.learnerDisplayName",
  feeHead: "m74.field.feeHead",
  feesOutstandingMinor: "m74.field.feesOutstandingMinor",
  collectedMinor: "m74.field.collectedMinor",
  currency: "m74.field.currency",
  academicYear: "m74.field.academicYear",
  capacity: "m74.field.capacity",
  department: "m74.field.department",
  staffCount: "m74.field.staffCount",
  subject: "m74.field.subject",
  markedCount: "m74.field.markedCount",
  missedCount: "m74.field.missedCount",
  markPercent: "m74.field.markPercent",
  exam: "m74.field.exam",
  seatCount: "m74.field.seatCount",
  program: "m74.field.program",
  applicationCount: "m74.field.applicationCount",
  offeredCount: "m74.field.offeredCount",
  enrolledCount: "m74.field.enrolledCount",
  rejectedCount: "m74.field.rejectedCount",
  withdrawnCount: "m74.field.withdrawnCount",
  route: "m74.field.route",
  tripCount: "m74.field.tripCount",
  completedCount: "m74.field.completedCount",
  cancelledCount: "m74.field.cancelledCount",
  lateCount: "m74.field.lateCount",
  delayMinutes: "m74.field.delayMinutes",
  campus: "m74.field.campus",
  loanCount: "m74.field.loanCount",
  returnedCount: "m74.field.returnedCount",
  overdueCount: "m74.field.overdueCount",
};

/** Plain names of the data sources; any other source shows the name the server sends. */
const SOURCE_KEY: Readonly<Record<string, MessageKey>> = {
  attendance_daily: "m74.source.attendanceDaily",
  fee_collections: "m74.source.feeCollections",
  enrolment_summary: "m74.source.enrolmentSummary",
  staff_attendance: "m74.source.staffAttendance",
  assessment_marks: "m74.source.assessmentMarks",
  exam_seats: "m74.source.examSeats",
  admissions: "m74.source.admissions",
  transport_trips: "m74.source.transportTrips",
  library_loans: "m74.source.libraryLoans",
};

export function useSourceName() {
  const t = useText();
  return ({ code, name }: Pick<Dataset, "code" | "name">) => {
    const known = Object.hasOwn(SOURCE_KEY, code) ? SOURCE_KEY[code] : undefined;
    return known ? t(known) : name;
  };
}

const FN_KEY = {
  count: "m74.fn.count",
  sum: "m74.fn.sum",
  avg: "m74.fn.avg",
  min: "m74.fn.min",
  max: "m74.fn.max",
} as const satisfies Readonly<Record<ReportAggregate["fn"], MessageKey>>;

const OP_KEY = {
  eq: "m74.op.eq",
  neq: "m74.op.neq",
  in: "m74.op.in",
  gte: "m74.op.gte",
  lte: "m74.op.lte",
  between: "m74.op.between",
  is_null: "m74.op.isNull",
} as const satisfies Readonly<Record<ReportFilter["op"], MessageKey>>;

/** The locale for `Intl`: the pseudo-locale has no number or date formats. */
export function useFormatLocale() {
  const { locale, timeZone } = useRuntime();
  return { locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale, timeZone };
}

/** Name of a day of the week; 0 is Sunday. */
export function weekdayName(weekday: number, locale: string): string {
  // 4 January 2026 is a Sunday.
  return new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(2026, 0, 4 + weekday)),
  );
}

/** Name of a report the viewer may open. */
export function useReportName() {
  const t = useText();
  const { data } = useReportDefinitions();
  return (id: string) => data?.items.find((row) => row.id === id)?.name ?? t("m74.report.unknown");
}

type Shape = Pick<
  ReportDefinition,
  "datasetCode" | "columns" | "groupBy" | "filters" | "aggregates" | "sort"
>;

/** Name of a field, or of a total over it. */
export function useFieldLabel() {
  const t = useText();
  return (key: string, fn: ReportAggregate["fn"] | null = null) => {
    const known = Object.hasOwn(FIELD_KEY, key) ? FIELD_KEY[key] : undefined;
    const field = known ? t(known) : key;
    return fn === null ? field : t(FN_KEY[fn], { field });
  };
}

/** What a report contains, in plain words. */
export function ReportShape({ report }: { readonly report: Shape }) {
  const t = useText();
  const { locale } = useFormatLocale();
  const { data } = useReportDatasets();
  const dataset = data?.items.find((row) => row.code === report.datasetCode);
  const typeOf = (key: string) => dataset?.fields.find((field) => field.key === key)?.type;
  const label = useFieldLabel();
  const sourceName = useSourceName();
  const one = (key: string, value: unknown): string => {
    const type = typeOf(key);
    if (typeof value === "number") {
      const number = formatNumber(value, locale);
      return type === "minor_units" ? t("m74.value.minorUnits", { value: number }) : number;
    }
    if (typeof value === "string" && type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return formatDate(value, { locale });
    }
    return typeof value === "string" ? value : JSON.stringify(value);
  };
  const filter = ({ field, op, value }: ReportFilter) => {
    const values = Array.isArray(value) ? value : [value];
    const isDate = typeOf(field) === "date" || typeOf(field) === "datetime";
    const key =
      isDate || (op !== "gte" && op !== "lte")
        ? OP_KEY[op]
        : op === "gte"
          ? "m74.op.atLeast"
          : "m74.op.atMost";
    return t(key, {
      field: label(field),
      value: op === "is_null" ? "" : values.map((item) => one(field, item)).join(" · "),
    });
  };
  const rows: readonly (readonly [MessageKey, readonly string[]])[] = [
    ["m74.shape.source", [dataset ? sourceName(dataset) : report.datasetCode]],
    ["m74.shape.columns", report.columns.map((key) => label(key))],
    ["m74.shape.groupBy", report.groupBy.map((key) => label(key))],
    ["m74.shape.filters", report.filters.map(filter)],
    ["m74.shape.totals", report.aggregates.map(({ field, fn }) => label(field, fn))],
    [
      "m74.shape.sort",
      report.sort.map(({ field, direction }) =>
        t(direction === "asc" ? "m74.sort.asc" : "m74.sort.desc", { field: label(field) }),
      ),
    ],
  ];
  return (
    <dl className="space-y-1">
      {rows
        .filter(([, values]) => values.length > 0)
        .map(([key, values]) => (
          <div key={key} className="flex flex-wrap gap-x-2">
            <dt className="text-text-secondary">{t(key)}</dt>
            <dd>{values.join(" · ")}</dd>
          </div>
        ))}
    </dl>
  );
}

/** True when the report shows, filters or sorts by a field about a person. */
export function usesPersonalData(report: Shape, datasets: readonly Dataset[]): boolean {
  const personal = new Set(
    datasets
      .find((row) => row.code === report.datasetCode)
      ?.fields.filter((field) => field.sensitivity !== "public")
      .map((field) => field.key),
  );
  return [
    ...report.columns,
    ...[...report.filters, ...report.aggregates, ...report.sort].map(({ field }) => field),
  ].some((key) => personal.has(key));
}

/** Says so when the list is longer than the one page that was loaded. */
export function MoreRows({
  page,
}: {
  readonly page: { readonly items: readonly unknown[]; readonly total: number };
}) {
  const t = useText();
  const { locale } = useFormatLocale();
  if (page.total <= page.items.length) return null;
  return (
    <p role="status" className="text-body-sm text-text-secondary">
      {t("m74.list.truncated", {
        shown: formatNumber(page.items.length, locale),
        total: formatNumber(page.total, locale),
      })}
    </p>
  );
}
