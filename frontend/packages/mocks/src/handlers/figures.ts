import {
  HomeFiguresSchema,
  type FigureSeries,
  type FiguresHome,
  type HomeFigure,
} from "@nexus/contracts";
import { entitled, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { ATTENDED, OPEN_APPLICATIONS, tenantLocale } from "./m28";
import { applicationsAt, learnersAt, sessionsAt } from "./places";
import { get, ok } from "./route";

/** The backend's `m28/figures.py` (D342): the same homes, rights, places and periods. */
const SCHOOL_DAYS = 10;
const LOOK_BACK_DAYS = 60;
const MONTHS = 6;

interface Ctx {
  readonly viewer: Viewer;
  readonly leader: boolean;
  readonly today: string;
  readonly currency: string;
}
type Found = Pick<HomeFigure, "value"> & Partial<Pick<HomeFigure, "previous" | "on" | "missing">>;
type Points = FigureSeries["points"];
type Unit = HomeFigure["unit"];

interface FigureSource extends Pick<HomeFigure, "code" | "moduleId" | "unit" | "href"> {
  readonly right: string;
  readonly find: (ctx: Ctx, right: string) => Found | null;
}
interface SeriesSource extends Pick<FigureSeries, "code" | "moduleId" | "unit"> {
  readonly right: string;
  readonly find: (ctx: Ctx, right: string) => Points;
}
interface Home {
  readonly home: FiguresHome;
  readonly fits: (ctx: Ctx) => boolean;
  readonly figures: readonly FigureSource[];
  readonly series: readonly SeriesSource[];
}

const rows = <T extends { tenantId: string }>({ viewer }: Ctx, items: readonly T[]) =>
  ofTenant(items, viewer.tenantId);

export function daysBefore(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/** The first day of the month that lies `months` before the month of `day`. */
export function monthsBack(day: string, months: number): string {
  const date = new Date(`${day.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - months);
  return date.toISOString().slice(0, 10);
}

function attendanceDays(ctx: Ctx, right: string): Points {
  const reach = sessionsAt(ctx.viewer, right);
  const first = daysBefore(ctx.today, LOOK_BACK_DAYS);
  const days = new Map(
    rows(ctx, mockDb.attendanceSessions)
      .filter((row) => row.status !== "open" && reach.has(row.id))
      .filter((row) => row.date > first && row.date <= ctx.today)
      .map((row) => [row.id, row.date]),
  );
  const sums = new Map<string, { marks: number; attended: number }>();
  for (const mark of rows(ctx, mockDb.attendanceMarks)) {
    const day = days.get(mark.sessionId);
    if (day === undefined) continue;
    const sum = sums.get(day) ?? { marks: 0, attended: 0 };
    sum.marks += 1;
    if (ATTENDED.has(mark.status)) sum.attended += 1;
    sums.set(day, sum);
  }
  return [...sums]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-SCHOOL_DAYS)
    .map(([on, { marks, attended }]) => ({ on, value: (attended / marks) * 100 }));
}

function attendance(ctx: Ctx, right: string): Found | null {
  const days = attendanceDays(ctx, right);
  const last = days.at(-1);
  if (last === undefined) return null;
  const reach = sessionsAt(ctx.viewer, right);
  const missing = rows(ctx, mockDb.attendanceSessions).filter(
    (row) => row.status === "open" && row.date === last.on && reach.has(row.id),
  ).length;
  return { value: last.value, previous: days.at(-2)?.value ?? null, on: last.on, missing };
}

/** Payments for invoices in reach only: their day in the institution and their amount. */
function payments(ctx: Ctx, right: string) {
  const reach = learnersAt(ctx.viewer, right);
  const hidden = new Set(
    rows(ctx, mockDb.feeInvoices)
      .filter((row) => !reach.has(row.learnerId))
      .map((row) => row.id),
  );
  return rows(ctx, mockDb.feePayments)
    .filter((row) => row.status === "succeeded" && row.currency === ctx.currency)
    .filter((row) => !row.invoiceIds.some((id) => hidden.has(id)))
    .map((row) => ({ on: tenantDate(ctx.viewer.tenantId, row.receivedAt), amount: row.amount }));
}

function received(ctx: Ctx, right: string, start: string, end: string): number {
  return payments(ctx, right)
    .filter((row) => row.on >= start && row.on <= end)
    .reduce((sum, row) => sum + row.amount, 0);
}

function feesMonth(ctx: Ctx, right: string): Found {
  const [first, before] = [monthsBack(ctx.today, 0), monthsBack(ctx.today, 1)];
  const sameDay = daysBefore(before, 1 - Number(ctx.today.slice(8)));
  const monthEnd = daysBefore(first, 1);
  const end = sameDay < monthEnd ? sameDay : monthEnd;
  return {
    value: received(ctx, right, first, ctx.today),
    previous: received(ctx, right, before, end) || null,
  };
}

function feesMonths(ctx: Ctx, right: string): Points {
  const starts = Array.from({ length: MONTHS }, (_, i) => monthsBack(ctx.today, MONTHS - 1 - i));
  const all = payments(ctx, right).filter((row) => row.on >= starts[0]! && row.on <= ctx.today);
  if (all.length === 0) return [];
  return starts.map((on) => ({
    on,
    value: all
      .filter((row) => row.on.slice(0, 7) === on.slice(0, 7))
      .reduce((sum, row) => sum + row.amount, 0),
  }));
}

function feesOverdue(ctx: Ctx, right: string): Found {
  const reach = learnersAt(ctx.viewer, right);
  const value = rows(ctx, mockDb.feeInvoices)
    .filter((row) => row.status === "issued" || row.status === "part_paid")
    .filter((row) => row.currency === ctx.currency && row.dueOn < ctx.today)
    .filter((row) => reach.has(row.learnerId))
    .reduce((sum, row) => sum + row.total - row.paid, 0);
  return { value };
}

function applications(ctx: Ctx, right: string): Found {
  const reach = applicationsAt(ctx.viewer, right);
  const open = rows(ctx, mockDb.applications).filter(
    (row) => OPEN_APPLICATIONS.has(row.status) && reach.has(row.id),
  );
  return { value: open.length };
}

const figure = (
  code: HomeFigure["code"],
  moduleId: HomeFigure["moduleId"],
  right: string,
  unit: Unit,
  href: string,
  find: FigureSource["find"],
): FigureSource => ({ code, moduleId, right, unit, href, find });

const series = (
  code: FigureSeries["code"],
  moduleId: FigureSeries["moduleId"],
  right: string,
  unit: Unit,
  find: SeriesSource["find"],
): SeriesSource => ({ code, moduleId, right, unit, find });

const ATTENDANCE_READ = "m17.attendance.read";
const FEES_READ = "m18.fees.read";
const FEES_MONTH = figure("feesMonth", "M18", FEES_READ, "minor_units", "/fees", feesMonth);
const FEES_OVERDUE = figure("feesOverdue", "M18", FEES_READ, "minor_units", "/fees", feesOverdue);
const FEES_MONTHS = series("feesMonths", "M18", FEES_READ, "minor_units", feesMonths);

const HOMES: readonly Home[] = [
  {
    home: "leader",
    fits: (ctx) => ctx.leader,
    figures: [
      figure("attendance", "M17", ATTENDANCE_READ, "percent", "/attendance", attendance),
      FEES_MONTH,
      FEES_OVERDUE,
      figure("applications", "M12", "m12.admissions.read", "count", "/admissions", applications),
    ],
    series: [
      series("attendanceDays", "M17", ATTENDANCE_READ, "percent", attendanceDays),
      FEES_MONTHS,
    ],
  },
];

export const figuresHandlers = [
  get("/me/figures", { module: "M28" }, ({ viewer, scenario }) => {
    const now = new Date();
    const ctx: Ctx = {
      viewer,
      leader: viewer.permissions.has("m28.dashboards.read"),
      today: tenantDate(viewer.tenantId, now),
      currency: tenantLocale(viewer.tenantId).currency,
    };
    const staff = ofTenant(mockDb.roleProfiles, viewer.tenantId).some(
      (row) => row.personId === viewer.personId && row.kind === "staff",
    );
    const open = (row: FigureSource | SeriesSource) =>
      entitled(viewer.tenantId, row.moduleId) && viewer.permissions.has(row.right);
    const currency = (unit: Unit) => (unit === "minor_units" ? ctx.currency : null);
    const fitting = scenario !== "empty" && (staff || ctx.leader) ? HOMES : [];
    const homes = fitting
      .filter((home) => home.fits(ctx))
      .map((home) => ({
        home: home.home,
        figures: home.figures.filter(open).flatMap(({ right, find, ...rest }) => {
          const found = find(ctx, right);
          const blank = { previous: null, on: null, missing: 0 };
          return found ? [{ ...rest, currency: currency(rest.unit), ...blank, ...found }] : [];
        }),
        series: home.series.filter(open).flatMap(({ right, find, ...rest }) => {
          const points = find(ctx, right);
          return points.length > 0 ? [{ ...rest, currency: currency(rest.unit), points }] : [];
        }),
      }))
      .filter((home) => home.figures.length > 0);
    return ok(HomeFiguresSchema, { homes, generatedAt: now.toISOString() });
  }),
];
