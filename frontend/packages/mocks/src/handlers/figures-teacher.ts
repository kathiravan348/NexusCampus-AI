import { mockDb } from "../db";
import { ownSessions } from "./attention";
import { ATTENDANCE_READ, attendance, attendanceDays } from "./figures-leader";
import { daysBefore, figure, rows, series, type Ctx, type Found, type Home } from "./figures-parts";
import { offeringsAt } from "./places";

/** The backend's `m28/home_teacher.py`: only classes and course spaces with their own name. */
const AHEAD_DAYS = 7;

const mine = ({ staffIds }: Ctx, ids: readonly string[]) => ids.some((id) => staffIds.has(id));

const ownSlots = (ctx: Ctx) =>
  rows(ctx, mockDb.timetableSlots).filter(
    (row) => !mockDb.draftSlots.includes(row.id) && mine(ctx, row.staffProfileIds),
  );

function fits(ctx: Ctx): boolean {
  if (ctx.leader) return false;
  return (
    rows(ctx, mockDb.subjectOfferings).some((row) => mine(ctx, row.staffProfileIds)) ||
    rows(ctx, mockDb.classGroups).some(
      (row) => row.homeroomStaffProfileId !== null && ctx.staffIds.has(row.homeroomStaffProfileId),
    ) ||
    ownSlots(ctx).length > 0
  );
}

/** Own published slots of today: a school day, within the slot's dates and its term. */
function lessonsToday(ctx: Ctx): Found {
  const { today } = ctx;
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
  const lessons = ownSlots(ctx)
    .filter((slot) => slot.weekday === weekday && slot.effectiveFrom <= today)
    .filter((slot) => slot.effectiveTo === null || slot.effectiveTo >= today)
    .filter((slot) => {
      const year = rows(ctx, mockDb.calendars).find((row) => row.id === slot.academicYearId);
      if (!year || year.startsOn > today || year.endsOn < today) return false;
      if (year.holidays.some((day) => day.date === today)) return false;
      const term = year.periods.find((row) => row.id === slot.periodId);
      return slot.periodId === null || (!!term && term.startsOn <= today && today <= term.endsOn);
    });
  return { value: lessons.length };
}

/** Handed in for an assignment of an own course space, without any feedback yet. */
function toMark(ctx: Ctx): Found {
  const spaces = new Set(
    rows(ctx, mockDb.courseSpaces)
      .filter((row) => row.status === "published" && mine(ctx, row.staffProfileIds))
      .map((row) => row.id),
  );
  const assignments = new Set(
    rows(ctx, mockDb.assignments)
      .filter((row) => row.status === "published" || row.status === "closed")
      .filter((row) => spaces.has(row.courseSpaceId))
      .map((row) => row.id),
  );
  const marked = new Set(rows(ctx, mockDb.submissionFeedback).map((row) => row.submissionId));
  const waiting = rows(ctx, mockDb.assignmentSubmissions).filter(
    (row) =>
      (row.status === "submitted" || row.status === "late") &&
      assignments.has(row.assignmentId) &&
      !marked.has(row.id),
  );
  return { value: waiting.length };
}

function assessmentsWeek(ctx: Ctx, right: string): Found {
  const reach = offeringsAt(ctx.viewer, right);
  const own = new Set(
    rows(ctx, mockDb.subjectOfferings)
      .filter((row) => reach.has(row.id) && mine(ctx, row.staffProfileIds))
      .map((row) => row.id),
  );
  const last = daysBefore(ctx.today, -AHEAD_DAYS);
  const due = rows(ctx, mockDb.assessments)
    .filter((row) => (row.status === "open" || row.status === "marking") && row.dueOn !== null)
    .filter(
      (row) => row.dueOn! >= ctx.today && row.dueOn! <= last && own.has(row.subjectOfferingId),
    );
  return { value: due.length };
}

export const TEACHER: Home = {
  home: "teacher",
  fits,
  figures: [
    figure("lessonsToday", "M16", "m16.timetable.read", "count", "/timetable", lessonsToday),
    figure("ownAttendance", "M17", ATTENDANCE_READ, "percent", "/attendance", (ctx, right) =>
      attendance(ctx, right, ownSessions(ctx.viewer, ctx.staffIds)),
    ),
    figure("toMark", "M32", "m32.submission.mark", "count", "/teaching/assignments", toMark),
    figure("assessmentsWeek", "M20", "m20.marks.enter", "count", "/gradebook", assessmentsWeek),
  ],
  series: [
    series("ownAttendanceDays", "M17", ATTENDANCE_READ, "percent", (ctx, right) =>
      attendanceDays(ctx, right, ownSessions(ctx.viewer, ctx.staffIds)),
    ),
  ],
};
