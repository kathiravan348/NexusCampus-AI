import { mockDb } from "../db";
import {
  APPLICATIONS,
  ATTENDANCE,
  ATTENDANCE_DAYS,
  ATTENDANCE_READ,
  FEES_MONTH,
  FEES_MONTHS,
  FEES_OVERDUE,
} from "./figures-leader";
import { FEES_TODAY, FEES_WEEK } from "./figures-office";
import {
  daysBefore,
  figure,
  monthsBack,
  rows,
  type Ctx,
  type Dashboard,
  type Found,
} from "./figures-parts";
import { applicationsAt, enquiriesAt, learnersAt, offeringsAt, sessionsAt } from "./places";

/** The backend's `m28/module_core.py`: admissions, learners, attendance, fees, marks and exams. */
const REGISTER_DAYS = 14;
const WEEK_DAYS = 7;
const EXAM_DAYS = 14;
const ADMISSIONS_READ = "m12.admissions.read";
const LEARNERS_READ = "m13.learner.read";
const MARKS_READ = "m20.marks.read";
const EXAMS_READ = "m21.exams.read";
const OPEN_ENQUIRIES: ReadonlySet<string> = new Set(["new", "contacted", "visit_booked"]);

export const count = (items: readonly unknown[]): Found => ({ value: items.length });
const within = (day: string | null, first: string, last: string) =>
  day !== null && day >= first && day <= last;
const ahead = (ctx: Ctx, days: number) => daysBefore(ctx.today, -days);

function enquiries(ctx: Ctx, right: string): Found {
  const reach = enquiriesAt(ctx.viewer, right);
  return count(
    rows(ctx, mockDb.enquiries).filter(
      (row) => OPEN_ENQUIRIES.has(row.status) && reach.has(row.id),
    ),
  );
}

function offers(ctx: Ctx, right: string): Found {
  const reach = applicationsAt(ctx.viewer, right);
  return count(
    rows(ctx, mockDb.admissionOffers).filter(
      (row) => row.status === "open" && row.expiresOn >= ctx.today && reach.has(row.applicationId),
    ),
  );
}

function learners(ctx: Ctx, right: string) {
  const reach = learnersAt(ctx.viewer, right);
  return rows(ctx, mockDb.learners).filter(
    (row) => (row.status === "enrolled" || row.status === "on_leave") && reach.has(row.id),
  );
}

const learnersNew = (ctx: Ctx, right: string): Found =>
  count(
    learners(ctx, right).filter((row) =>
      within(row.admissionDate, monthsBack(ctx.today, 0), ctx.today),
    ),
  );

function learnersNoClass(ctx: Ctx, right: string): Found {
  const inClass = new Set(
    rows(ctx, mockDb.enrolments)
      .filter((row) => row.status === "active")
      .filter((row) => row.effectiveTo === null || row.effectiveTo >= ctx.today)
      .map((row) => row.learnerId),
  );
  return count(learners(ctx, right).filter((row) => !inClass.has(row.id)));
}

function registersOpen(ctx: Ctx, right: string): Found {
  const reach = sessionsAt(ctx.viewer, right);
  const first = daysBefore(ctx.today, REGISTER_DAYS);
  return count(
    rows(ctx, mockDb.attendanceSessions).filter(
      (row) => row.status === "open" && within(row.date, first, ctx.today) && reach.has(row.id),
    ),
  );
}

function assessments(ctx: Ctx, right: string) {
  const reach = offeringsAt(ctx.viewer, right);
  return rows(ctx, mockDb.assessments).filter(
    (row) =>
      (row.status === "open" || row.status === "marking") && reach.has(row.subjectOfferingId),
  );
}

const assessmentsDue = (ctx: Ctx, right: string): Found =>
  count(
    assessments(ctx, right).filter((row) => within(row.dueOn, ctx.today, ahead(ctx, WEEK_DAYS))),
  );

const marksWaiting = (ctx: Ctx, right: string): Found =>
  count(assessments(ctx, right).filter((row) => row.dueOn !== null && row.dueOn < ctx.today));

function papers(ctx: Ctx, right: string) {
  const reach = offeringsAt(ctx.viewer, right);
  return rows(ctx, mockDb.examPapers).filter(
    (row) => within(row.date, ctx.today, ahead(ctx, EXAM_DAYS)) && reach.has(row.subjectOfferingId),
  );
}

function papersNoSeats(ctx: Ctx, right: string): Found {
  const seated = new Set(rows(ctx, mockDb.seatAssignments).map((row) => row.examPaperId));
  return count(papers(ctx, right).filter((row) => !seated.has(row.id)));
}

export const CORE = {
  M12: {
    figures: [
      APPLICATIONS,
      figure("enquiriesOpen", "M12", ADMISSIONS_READ, "count", "/admissions", enquiries),
      figure("offersOpen", "M12", ADMISSIONS_READ, "count", "/admissions", offers),
    ],
    series: [],
  },
  M13: {
    figures: [
      figure("learnersEnrolled", "M13", LEARNERS_READ, "count", "/learners", (ctx, right) =>
        count(learners(ctx, right)),
      ),
      figure("learnersNew", "M13", LEARNERS_READ, "count", "/learners", learnersNew),
      figure("learnersNoClass", "M13", LEARNERS_READ, "count", "/learners", learnersNoClass),
    ],
    series: [],
  },
  M17: {
    figures: [
      ATTENDANCE,
      figure("registersOpen", "M17", ATTENDANCE_READ, "count", "/attendance", registersOpen),
    ],
    series: [ATTENDANCE_DAYS],
  },
  M18: { figures: [FEES_TODAY, FEES_MONTH, FEES_OVERDUE, FEES_WEEK], series: [FEES_MONTHS] },
  M20: {
    figures: [
      figure("assessmentsDue", "M20", MARKS_READ, "count", "/gradebook", assessmentsDue),
      figure("marksWaiting", "M20", MARKS_READ, "count", "/gradebook", marksWaiting),
    ],
    series: [],
  },
  M21: {
    figures: [
      figure("papersSoon", "M21", EXAMS_READ, "count", "/exams", (ctx, right) =>
        count(papers(ctx, right)),
      ),
      figure("papersNoSeats", "M21", EXAMS_READ, "count", "/exams", papersNoSeats),
    ],
    series: [],
  },
} as const satisfies Readonly<Record<string, Dashboard>>;
