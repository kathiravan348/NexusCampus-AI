import {
  AttentionSchema,
  type AttendanceSession,
  type AttentionCode,
  type AttentionEntry,
} from "@nexus/contracts";
import { entitled, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { tripsNoTaker, visitorsLate } from "./figures-movement";
import { daysBefore } from "./figures-parts";
import { visibleRequests } from "./m63";
import { applicationsAt, classesAt, learnersAt, offeringsAt, sessionsAt } from "./places";
import { get, ok } from "./route";

/** The backend's `m28/attention.py` (D341): the same kinds, rights, places and order. */
const REGISTER_DAYS = 14;
const CRITICAL: ReadonlySet<AttentionCode> = new Set(["dataRequests", "boardersLate"]);

interface Ctx {
  readonly viewer: Viewer;
  readonly staffIds: ReadonlySet<string>;
  readonly leader: boolean;
  /** Now, and the day of the institution. */
  readonly at: string;
  readonly today: string;
}

/** Since when a row waits (a day or a time), and whether it is late. */
interface Waiting {
  readonly since: string | null;
  readonly late: boolean;
}

interface Source {
  readonly code: AttentionCode;
  readonly moduleId: AttentionEntry["moduleId"];
  readonly right: string;
  readonly href: string;
  readonly find: (ctx: Ctx) => readonly Waiting[];
}

const rows = <T extends { tenantId: string }>({ viewer }: Ctx, items: readonly T[]) =>
  ofTenant(items, viewer.tenantId);
const mine = ({ staffIds }: Ctx, ids: readonly string[]) => ids.some((id) => staffIds.has(id));

/** Sessions these staff take themselves, of their timetable slots or of the classes they lead. */
export function ownSessions(viewer: Viewer, staffIds: ReadonlySet<string>) {
  const slots = new Set(
    ofTenant(mockDb.timetableSlots, viewer.tenantId)
      .filter((row) => !mockDb.draftSlots.includes(row.id))
      .filter((row) => row.staffProfileIds.some((id) => staffIds.has(id)))
      .map((row) => row.id),
  );
  const homerooms = new Set(
    ofTenant(mockDb.classGroups, viewer.tenantId)
      .filter((row) => row.homeroomStaffProfileId && staffIds.has(row.homeroomStaffProfileId))
      .map((row) => row.id),
  );
  return (row: AttendanceSession) =>
    (row.takenByStaffProfileId !== null && staffIds.has(row.takenByStaffProfileId)) ||
    (row.timetableSlotId !== null && slots.has(row.timetableSlotId)) ||
    (row.classGroupId !== null && homerooms.has(row.classGroupId));
}

function registers(ctx: Ctx): Waiting[] {
  const from = daysBefore(ctx.today, REGISTER_DAYS);
  const reach = sessionsAt(ctx.viewer, "m17.attendance.mark");
  const own = ownSessions(ctx.viewer, ctx.staffIds);
  return rows(ctx, mockDb.attendanceSessions)
    .filter((row) => row.status === "open" && row.date >= from && row.date <= ctx.today)
    .filter((row) => reach.has(row.id) && (ctx.leader || own(row)))
    .map((row) => ({ since: row.date, late: row.date < ctx.today }));
}

function learnerLeave(ctx: Ctx): Waiting[] {
  const reach = learnersAt(ctx.viewer, "m17.leave.decide");
  return rows(ctx, mockDb.leaveRequests)
    .filter((row) => row.status === "pending" && reach.has(row.learnerId))
    .map((row) => ({ since: row.from, late: row.from <= ctx.today }));
}

function overdueFees(ctx: Ctx): Waiting[] {
  const reach = learnersAt(ctx.viewer, "m18.fees.read");
  return rows(ctx, mockDb.feeInvoices)
    .filter((row) => row.status === "issued" || row.status === "part_paid")
    .filter((row) => row.total > row.paid && row.dueOn < ctx.today && reach.has(row.learnerId))
    .map((row) => ({ since: row.dueOn, late: true }));
}

function refunds(ctx: Ctx): Waiting[] {
  const reach = learnersAt(ctx.viewer, "m18.fees.manage");
  const invoices = new Set(
    rows(ctx, mockDb.feeInvoices)
      .filter((row) => reach.has(row.learnerId))
      .map((row) => row.id),
  );
  const payments = new Set(
    rows(ctx, mockDb.feePayments)
      .filter((row) => row.invoiceIds.every((id) => invoices.has(id)))
      .map((row) => row.id),
  );
  return rows(ctx, mockDb.feeRefunds)
    .filter((row) => row.status === "requested" && payments.has(row.paymentId))
    .map((row) => ({ since: row.createdAt, late: false }));
}

function applications(ctx: Ctx): Waiting[] {
  const reach = applicationsAt(ctx.viewer, "m12.admissions.manage");
  return rows(ctx, mockDb.applications)
    .filter((row) => row.status === "submitted" || row.status === "under_review")
    .filter((row) => reach.has(row.id))
    .map((row) => ({ since: row.submittedAt, late: false }));
}

function marks(ctx: Ctx): Waiting[] {
  const reach = offeringsAt(ctx.viewer, "m20.marks.enter");
  const offerings = new Set(
    rows(ctx, mockDb.subjectOfferings)
      .filter((row) => reach.has(row.id) && (ctx.leader || mine(ctx, row.staffProfileIds)))
      .map((row) => row.id),
  );
  return rows(ctx, mockDb.assessments)
    .filter((row) => row.status === "open" || row.status === "marking")
    .filter((row) => row.dueOn !== null && row.dueOn < ctx.today)
    .filter((row) => offerings.has(row.subjectOfferingId))
    .map((row) => ({ since: row.dueOn, late: true }));
}

function reportCards(ctx: Ctx): Waiting[] {
  const right = "m22.reports.publish";
  const [classes, learners] = [classesAt(ctx.viewer, right), learnersAt(ctx.viewer, right)];
  return rows(ctx, mockDb.reportCards)
    .filter((row) => row.status === "approved")
    .filter((row) =>
      row.classGroupId ? classes.has(row.classGroupId) : learners.has(row.learnerId),
    )
    .map((row) => ({ since: row.updatedAt, late: false }));
}

function outPasses(ctx: Ctx): Waiting[] {
  return rows(ctx, mockDb.outPasses)
    .filter((row) => row.status === "requested")
    .map((row) => ({ since: row.leaveAt, late: row.leaveAt < ctx.at }));
}

function boardersLate(ctx: Ctx): Waiting[] {
  return rows(ctx, mockDb.outPasses)
    .filter((row) => (row.status === "out" || row.status === "overdue") && row.returnBy < ctx.at)
    .map((row) => ({ since: row.returnBy, late: true }));
}

const source = (
  code: AttentionCode,
  moduleId: AttentionEntry["moduleId"],
  right: string,
  href: string,
  find: Source["find"],
): Source => ({ code, moduleId, right, href, find });

const SOURCES: readonly Source[] = [
  source("boardersLate", "M53", "m53.outpass.approve", "/campus/hostel", boardersLate),
  source("dataRequests", "M06", "m06.request.manage", "/privacy", (ctx) =>
    rows(ctx, mockDb.dataRequests)
      .filter((row) => row.status === "received" || row.status === "in_progress")
      .map((row) => ({ since: row.dueAt, late: row.dueAt < ctx.at })),
  ),
  source("registers", "M17", "m17.attendance.mark", "/attendance", registers),
  source("visitorsLate", "M60", "m60.visitor.manage", "/campus/visitors", (ctx) =>
    visitorsLate(ctx.viewer, "m60.visitor.manage", new Date(ctx.at)).map((row) => ({
      since: row.expectedTo,
      late: true,
    })),
  ),
  source("tripsNoTaker", "M52", "m52.transport.manage", "/campus/transport", (ctx) =>
    tripsNoTaker(ctx, "m52.transport.manage").map((row) => ({ since: row.date, late: false })),
  ),
  source("learnerLeave", "M17", "m17.leave.decide", "/attendance/leave", learnerLeave),
  source("marks", "M20", "m20.marks.enter", "/gradebook", marks),
  source("reportCards", "M22", "m22.reports.publish", "/report-cards", reportCards),
  source("lessonPlans", "M29", "m29.lessonplan.review", "/teaching/curriculum", (ctx) =>
    rows(ctx, mockDb.lessonPlans)
      .filter((row) => row.status === "submitted" && !ctx.staffIds.has(row.staffProfileId))
      .map((row) => ({ since: row.date, late: row.date !== null && row.date <= ctx.today })),
  ),
  source("applications", "M12", "m12.admissions.manage", "/admissions", applications),
  source("overdueFees", "M18", "m18.fees.read", "/fees", overdueFees),
  source("refunds", "M18", "m18.fees.manage", "/fees", refunds),
  source("staffLeave", "M49", "m49.leave.approve", "/people/time", (ctx) =>
    rows(ctx, mockDb.staffLeaveRequests)
      .filter((row) => row.status === "pending" && !ctx.staffIds.has(row.staffProfileId))
      .map((row) => ({ since: row.from, late: row.from <= ctx.today })),
  ),
  source("outPasses", "M53", "m53.outpass.approve", "/campus/hostel", outPasses),
  source("purchases", "M58", "m58.procurement.manage", "/operations/procurement", (ctx) =>
    rows(ctx, mockDb.purchaseRequisitions)
      .filter((row) => row.status === "submitted")
      .map((row) => ({ since: row.submittedAt, late: false })),
  ),
  source("repairs", "M59", "m59.facility.manage", "/operations/facilities", (ctx) =>
    rows(ctx, mockDb.maintenanceTickets)
      .filter((row) => row.status === "open")
      .map((row) => ({ since: row.reportedAt, late: false })),
  ),
  source("serviceRequests", "M63", "m63.ticket.manage", "/operations/service-desk", (ctx) =>
    visibleRequests(ctx.viewer)
      .filter((row) => row.status === "open" || row.status === "in_progress")
      .map((row) => ({ since: row.createdAt, late: row.dueBy < ctx.at })),
  ),
];
const RANK = { critical: 0, warning: 1, info: 2 } as const;

function entryOf(ctx: Ctx, { code, moduleId, href, find }: Source): AttentionEntry[] {
  const waiting = find(ctx);
  if (waiting.length === 0) return [];
  const late = waiting.filter((row) => row.late).length;
  const oldest = waiting.flatMap((row) => (row.since === null ? [] : [row.since])).sort()[0];
  return [
    {
      code,
      moduleId,
      count: waiting.length,
      late,
      oldestOn:
        oldest === undefined
          ? null
          : oldest.length > 10
            ? tenantDate(ctx.viewer.tenantId, oldest)
            : oldest,
      urgency: late === 0 ? "info" : CRITICAL.has(code) ? "critical" : "warning",
      href,
    },
  ];
}

export const attentionHandlers = [
  get("/me/attention", { module: "M28" }, ({ viewer, scenario }) => {
    const now = new Date();
    const ctx: Ctx = {
      viewer,
      staffIds: new Set(
        ofTenant(mockDb.roleProfiles, viewer.tenantId)
          .filter((row) => row.personId === viewer.personId && row.kind === "staff")
          .map((row) => row.id),
      ),
      leader: viewer.permissions.has("m28.dashboards.read"),
      at: now.toISOString(),
      today: tenantDate(viewer.tenantId, now),
    };
    const checked = SOURCES.filter(
      (row) => entitled(viewer.tenantId, row.moduleId) && viewer.permissions.has(row.right),
    );
    const entries = scenario === "empty" ? [] : checked.flatMap((row) => entryOf(ctx, row));
    return ok(AttentionSchema, {
      entries: entries.sort((a, b) => RANK[a.urgency] - RANK[b.urgency]),
      checked: checked.map((row) => row.code),
      generatedAt: ctx.at,
    });
  }),
];
