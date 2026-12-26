import {
  LEAVE_DAYS_MAX,
  LearnerLeaveDecisionSchema,
  LeaveRequestInputSchema,
  LeaveRequestSchema,
  pageSchema,
  type AttendanceSession,
  type DayAway,
  type LeaveRequest,
} from "@nexus/contracts";
import { ApiFailure, familyOf, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { daysBefore } from "./figures-parts";
import { contextOf } from "./figures";
import { familyLearners, isStaff } from "./m17Family";
import { activeStaffId } from "./online-write";
import { learnersAt } from "./places";
import { found, get, list, param } from "./route";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

/** The backend's `m17/leave.py` (NEX-884, D345). */
const DECIDE = "m17.leave.decide";
const FAMILY = { module: "M17", permission: null } as const;
const STAFF = { module: "M17", permission: DECIDE } as const;

const invalid = (path: string, message: string) =>
  new ApiFailure("invalid_request", [{ path, message }]);

const own = (viewer: Viewer) => ofTenant(mockDb.leaveRequests, viewer.tenantId);

/** The learners of a family; 403 for staff and for people without a learner, before anything else. */
function familyOnly(viewer: Viewer): Set<string> {
  if (isStaff(viewer)) throw new ApiFailure("forbidden");
  return familyLearners(viewer);
}

/** Changes the row in place, checked as a whole. */
async function change(
  viewer: Viewer,
  row: LeaveRequest,
  action: string,
  next: Partial<LeaveRequest>,
) {
  if (row.status !== "pending") throw new ApiFailure("conflict");
  const saved = LeaveRequestSchema.parse({ ...row, ...next, updatedAt: new Date().toISOString() });
  Object.assign(row, saved);
  await appendAudit(viewer, {
    module: "M17",
    action: `m17.leaveRequest.${action}`,
    targetType: "leaveRequest",
    targetId: row.id,
    fields: Object.keys(next),
  });
  return json(saved);
}

export const leaveHandlers = [
  get("/leave-requests", { module: "M17" }, (ctx) => {
    const { viewer } = ctx;
    const canDecide = viewer.permissions.has(DECIDE);
    // Staff need decision permission even if they also have a family link.
    if (!canDecide && isStaff(viewer)) throw new ApiFailure("forbidden");
    const reach = canDecide ? learnersAt(viewer, DECIDE) : familyLearners(viewer);
    const rows = own(viewer).filter((row) => reach.has(row.learnerId));
    const waiting = param(ctx.url, "waiting");
    if (waiting === null) return list(ctx, rows, pageSchema(LeaveRequestSchema));
    if (waiting !== "true" && waiting !== "false") throw invalid("waiting", "true or false");
    const turn = waiting === "true" ? 1 : -1;
    const kept = rows
      .filter((row) => (row.status === "pending") === (waiting === "true"))
      .sort((a, b) => turn * a.from.localeCompare(b.from));
    return list(ctx, kept, pageSchema(LeaveRequestSchema));
  }),
  writeRoute("post", "/leave-requests", FAMILY, async ({ viewer, request }) => {
    const mine = familyOnly(viewer);
    const input = await readBody(request, LeaveRequestInputSchema);
    const learner = found(
      ofTenant(mockDb.learners, viewer.tenantId).find(
        (row) => row.id === input.learnerId && mine.has(row.id),
      ),
    );
    const person = mockDb.people.find((row) => row.id === learner.personId);
    if (learner.personId === viewer.personId && person?.isMinor) throw new ApiFailure("forbidden");
    if (learner.status !== "enrolled" && learner.status !== "on_leave") {
      throw new ApiFailure("conflict");
    }
    const { today } = contextOf(viewer, new Date());
    if (input.from < daysBefore(today, 7) || input.from > daysBefore(today, -366)) {
      throw invalid("from", "Choose a day from a week ago to a year ahead");
    }
    if (input.to > daysBefore(input.from, 1 - LEAVE_DAYS_MAX)) {
      throw invalid("to", "Leave can last 60 days at most");
    }
    const taken = own(viewer).some(
      (row) =>
        row.learnerId === learner.id &&
        (row.status === "pending" || row.status === "approved") &&
        row.from <= input.to &&
        row.to >= input.from,
    );
    if (taken) throw new ApiFailure("conflict");
    const now = new Date().toISOString();
    const row = LeaveRequestSchema.parse({
      ...input,
      id: newId("lvr"),
      tenantId: viewer.tenantId,
      requestedByPersonId: viewer.personId,
      status: "pending",
      decidedByStaffProfileId: null,
      decidedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    mockDb.leaveRequests.push(row);
    await appendAudit(viewer, {
      module: "M17",
      action: "m17.leaveRequest.created",
      targetType: "leaveRequest",
      targetId: row.id,
      fields: Object.keys(input),
    });
    return json(row, 201);
  }),
  writeRoute("post", "/leave-requests/:id/cancel", FAMILY, async ({ viewer, params }) => {
    const mine = familyOnly(viewer);
    const row = found(
      own(viewer).find(
        (item) => item.id === params["id"] && item.requestedByPersonId === viewer.personId,
      ),
    );
    found(mine.has(row.learnerId) ? row : undefined);
    return change(viewer, row, "cancelled", { status: "cancelled" });
  }),
  writeRoute("post", "/leave-requests/:id/decision", STAFF, async (ctx) => {
    const { viewer, params } = ctx;
    const { decision } = await readBody(ctx.request, LearnerLeaveDecisionSchema);
    const staff = activeStaffId(viewer);
    const reach = learnersAt(viewer, DECIDE);
    const row = found(
      own(viewer).find((item) => item.id === params["id"] && reach.has(item.learnerId)),
    );
    const person = mockDb.learners.find((item) => item.id === row.learnerId)?.personId;
    const related = person !== undefined && familyOf(viewer).has(person);
    if (related || row.requestedByPersonId === viewer.personId) throw new ApiFailure("forbidden");
    return change(viewer, row, decision, {
      status: decision,
      decidedByStaffProfileId: staff,
      decidedAt: new Date().toISOString(),
    });
  }),
];

/** The roll call's days-away check with learners on approved leave; a school trip counts first. */
export function withLeave(
  session: AttendanceSession,
  roster: ReadonlySet<string>,
  away: readonly DayAway[],
): DayAway[] {
  const known = new Set(away.map((row) => row.learnerId));
  const leave = new Set(
    ofTenant(mockDb.leaveRequests, session.tenantId)
      .filter(
        (row) =>
          row.status === "approved" &&
          row.from <= session.date &&
          row.to >= session.date &&
          roster.has(row.learnerId) &&
          !known.has(row.learnerId),
      )
      .map((row) => row.learnerId),
  );
  return [
    ...away,
    ...[...leave].map((learnerId) => ({ learnerId, suggestedStatus: "on_leave" as const })),
  ].sort((a, b) => a.learnerId.localeCompare(b.learnerId));
}
