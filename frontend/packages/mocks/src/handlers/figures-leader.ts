import type { AttendanceSession } from "@nexus/contracts";
import { tenantDate } from "../context";
import { mockDb } from "../db";
import {
  daysBefore,
  figure,
  monthsBack,
  rows,
  series,
  type Ctx,
  type Found,
  type Home,
  type Points,
} from "./figures-parts";
import { latestMarks } from "./latest-marks";
import { ATTENDED, OPEN_APPLICATIONS } from "./m28";
import { applicationsAt, learnersAt, sessionsAt } from "./places";

/** The backend's `m28/home_leader.py`; other homes use its attendance and fee figures too. */
const SCHOOL_DAYS = 10;
const LOOK_BACK_DAYS = 60;
const MONTHS = 6;

export type SessionFilter = (row: AttendanceSession) => boolean;

export function attendanceDays(ctx: Ctx, right: string, only: SessionFilter = () => true): Points {
  const reach = sessionsAt(ctx.viewer, right);
  const first = daysBefore(ctx.today, LOOK_BACK_DAYS);
  const days = new Map(
    rows(ctx, mockDb.attendanceSessions)
      .filter((row) => row.status !== "open" && reach.has(row.id) && only(row))
      .filter((row) => row.date > first && row.date <= ctx.today)
      .map((row) => [row.id, row.date]),
  );
  const sums = new Map<string, { marks: number; attended: number }>();
  for (const mark of latestMarks(rows(ctx, mockDb.attendanceMarks))) {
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

export function attendance(
  ctx: Ctx,
  right: string,
  only: SessionFilter = () => true,
): Found | null {
  const days = attendanceDays(ctx, right, only);
  const last = days.at(-1);
  if (last === undefined) return null;
  const reach = sessionsAt(ctx.viewer, right);
  const missing = rows(ctx, mockDb.attendanceSessions).filter(
    (row) => row.status === "open" && row.date === last.on && reach.has(row.id) && only(row),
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

export function received(ctx: Ctx, right: string, start: string, end: string): number {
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

export const ATTENDANCE_READ = "m17.attendance.read";
export const FEES_READ = "m18.fees.read";
export const FEES_MONTH = figure("feesMonth", "M18", FEES_READ, "minor_units", "/fees", feesMonth);
export const FEES_OVERDUE = figure(
  "feesOverdue",
  "M18",
  FEES_READ,
  "minor_units",
  "/fees",
  feesOverdue,
);
export const FEES_MONTHS = series("feesMonths", "M18", FEES_READ, "minor_units", feesMonths);

export const ATTENDANCE = figure(
  "attendance",
  "M17",
  ATTENDANCE_READ,
  "percent",
  "/attendance",
  (ctx, right) => attendance(ctx, right),
);
export const ATTENDANCE_DAYS = series(
  "attendanceDays",
  "M17",
  ATTENDANCE_READ,
  "percent",
  (ctx, right) => attendanceDays(ctx, right),
);
export const APPLICATIONS = figure(
  "applications",
  "M12",
  "m12.admissions.read",
  "count",
  "/admissions",
  applications,
);

export const LEADER: Home = {
  home: "leader",
  fits: (ctx) => ctx.leader,
  figures: [ATTENDANCE, FEES_MONTH, FEES_OVERDUE, APPLICATIONS],
  series: [ATTENDANCE_DAYS, FEES_MONTHS],
};
