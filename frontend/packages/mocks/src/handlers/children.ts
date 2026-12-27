import {
  ChildrenHomeSchema,
  type AttentionEntry,
  type ChildHome,
  type HomeFigure,
  type Learner,
} from "@nexus/contracts";
import { entitled, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { latestMarks } from "./latest-marks";
import { daysBefore, rows } from "./figures-parts";
import { learningSpaceAccess } from "./learningSpaces";
import { maySign } from "./m66";
import { mockConsentStates } from "./m66-consents-store";
import { ATTENDED, familyLearners } from "./m28";
import { get, ok } from "./route";

/** What waits and the first figures for each child, as the backend's `m28/children.py` (NEX-857). */
const ATTENDANCE_DAYS = 30;
const WORK_AHEAD_MS = 14 * 86_400_000;

interface Ctx {
  readonly viewer: Viewer;
  readonly learner: Learner;
  readonly now: Date;
  readonly today: string;
}
interface Waiting {
  readonly since: string;
  readonly late: boolean;
}
interface Source extends Pick<AttentionEntry, "code" | "moduleId" | "href"> {
  /** Rights this list needs besides being family; none for the pages open to every family. */
  readonly rights?: readonly string[];
  /** Only for the learner's own entry, not for a guardian. */
  readonly own?: boolean;
  readonly find: (ctx: Ctx) => Waiting[];
}

const owed = ({ viewer, learner }: Ctx) =>
  rows({ viewer }, mockDb.feeInvoices).filter(
    (row) =>
      row.learnerId === learner.id &&
      ["issued", "part_paid"].includes(row.status) &&
      row.total > row.paid,
  );

function consents({ viewer, learner, now }: Ctx): Waiting[] {
  if (!maySign(viewer, learner.id)) return [];
  return rows({ viewer }, mockDb.trips)
    .filter((row) => ["open_for_consent", "confirmed"].includes(row.status))
    .filter((row) => row.learnerIds.includes(learner.id))
    .filter((row) => mockConsentStates(row, [learner.id]).get(learner.id) === "missing")
    .flatMap((row) => {
      const plan = rows({ viewer }, mockDb.tripVersions).find(
        (version) => version.tripId === row.id && version.version === row.currentVersion,
      );
      return plan && Date.parse(plan.departsAt) > +now
        ? [{ since: tenantDate(row.tenantId, plan.departsAt), late: false }]
        : [];
    });
}

/** Assignments of the learner's own courses that still take work and have none handed in. */
function work({ viewer, learner, now }: Ctx): Waiting[] {
  const classes = rows({ viewer }, mockDb.enrolments).filter(
    (row) => row.learnerId === learner.id && row.status === "active",
  );
  const spaces = new Set(
    learningSpaceAccess(viewer, "m32.assignment.manage")
      .spaces.filter(
        (space) =>
          space.status === "published" &&
          classes.some(
            (row) =>
              row.classGroupId !== null &&
              space.classGroupIds.includes(row.classGroupId) &&
              (space.academicYearId === null || row.academicYearId === space.academicYearId),
          ),
      )
      .map((space) => space.id),
  );
  return rows({ viewer }, mockDb.assignments)
    .filter((row) => spaces.has(row.courseSpaceId) && row.status === "published")
    .filter((row) => {
      const due = Date.parse(row.dueAt);
      const closes = row.lateUntil === null ? Infinity : Date.parse(row.lateUntil);
      return Date.parse(row.openAt) <= +now && due < +now + WORK_AHEAD_MS && closes >= +now;
    })
    .filter((row) => {
      const latest = rows({ viewer }, mockDb.assignmentSubmissions)
        .filter((sent) => sent.assignmentId === row.id)
        .filter(
          (sent) => sent.learnerId === learner.id || sent.groupLearnerIds.includes(learner.id),
        )
        .sort((a, b) => b.attempt - a.attempt)[0];
      return latest === undefined || ["draft", "resubmission_requested"].includes(latest.status);
    })
    .map((row) => ({
      since: tenantDate(row.tenantId, row.dueAt),
      late: Date.parse(row.dueAt) < +now,
    }));
}

const SOURCES: readonly Source[] = [
  {
    code: "feesDue",
    moduleId: "M18",
    href: "/fees",
    find: (ctx) => owed(ctx).map((row) => ({ since: row.dueOn, late: row.dueOn < ctx.today })),
  },
  {
    code: "tripConsents",
    moduleId: "M66",
    href: "/campus/trips",
    rights: ["m66.trips.read", "m66.consent.give"],
    find: consents,
  },
  {
    code: "assignmentsDue",
    moduleId: "M32",
    href: "/teaching/assignments",
    rights: ["m32.assignment.read"],
    own: true,
    find: work,
  },
  {
    code: "leaveWaiting",
    moduleId: "M17",
    href: "/attendance",
    find: ({ viewer, learner, today }) =>
      rows({ viewer }, mockDb.leaveRequests)
        .filter((row) => row.learnerId === learner.id && row.status === "pending")
        .map((row) => ({ since: row.from, late: row.from < today })),
  },
];

function entry(source: Source, found: readonly Waiting[]): AttentionEntry[] {
  if (found.length === 0) return [];
  const late = found.filter((row) => row.late).length;
  return [
    {
      code: source.code,
      moduleId: source.moduleId,
      count: found.length,
      late,
      oldestOn: found.map((row) => row.since).sort()[0]!,
      urgency: late > 0 ? "warning" : "info",
      href: source.href,
    },
  ];
}

function attendance({ viewer, learner, today }: Ctx): number | null {
  const from = daysBefore(today, ATTENDANCE_DAYS);
  const sessions = new Set(
    rows({ viewer }, mockDb.attendanceSessions)
      .filter((row) => ["submitted", "locked"].includes(row.status))
      .filter((row) => row.date > from && row.date <= today)
      .map((row) => row.id),
  );
  const marks = latestMarks(rows({ viewer }, mockDb.attendanceMarks)).filter(
    (row) => row.learnerId === learner.id && sessions.has(row.sessionId),
  );
  const attended = marks.filter((row) => ATTENDED.has(row.status)).length;
  return marks.length === 0 ? null : (attended / marks.length) * 100;
}

function childHome(ctx: Ctx): ChildHome {
  const { viewer, learner } = ctx;
  const on = (moduleId: AttentionEntry["moduleId"]) => entitled(viewer.tenantId, moduleId);
  const mine = SOURCES.filter(
    (source) =>
      on(source.moduleId) &&
      (source.rights ?? []).every((right) => viewer.permissions.has(right)) &&
      (!source.own || learner.personId === viewer.personId),
  );
  const { currency } = ofTenant(mockDb.institutions, viewer.tenantId).find(
    (row) => row.id === learner.institutionId,
  )!.locale;
  const plain = { currency: null, previous: null, on: null, missing: 0 } as const;
  const share = on("M17") ? attendance(ctx) : null;
  const figures: HomeFigure[] = [];
  if (share !== null) {
    const code = "childAttendance";
    figures.push({
      ...plain,
      code,
      moduleId: "M17",
      value: share,
      unit: "percent",
      href: "/attendance",
    });
  }
  if (on("M18")) {
    const value = owed(ctx)
      .filter((row) => row.currency === currency)
      .reduce((total, row) => total + row.total - row.paid, 0);
    const unit = "minor_units";
    figures.push({
      ...plain,
      code: "feesOpen",
      moduleId: "M18",
      value,
      unit,
      currency,
      href: "/fees",
    });
  }
  return {
    learnerId: learner.id,
    waiting: mine
      .flatMap((source) => entry(source, source.find(ctx)))
      .sort((a, b) => Number(a.late === 0) - Number(b.late === 0)),
    checked: mine.map((source) => source.code),
    figures,
  };
}

export const childrenHandlers = [
  get("/me/children", { module: "M28" }, ({ viewer }) => {
    const now = new Date();
    const today = tenantDate(viewer.tenantId, now);
    const family = familyLearners(viewer).slice(0, 10);
    return ok(ChildrenHomeSchema, {
      children: family
        .map((learner) => childHome({ viewer, learner, now, today }))
        .sort((a, b) => a.learnerId.localeCompare(b.learnerId)),
      generatedAt: now.toISOString(),
    });
  }),
];
