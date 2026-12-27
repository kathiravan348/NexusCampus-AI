import {
  LeaveBalanceSchema,
  LeavePolicySchema,
  LeaveRequestStatusSchema,
  LeaveTypeSchema,
  ShiftAssignmentSchema,
  ShiftSchema,
  StaffAttendanceDaySchema,
  StaffClockEventSchema,
  StaffLeaveRequestSchema,
  pageSchema,
  type StaffLeaveRequest,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { found, get, list, newest, ok, param, type RouteContext } from "./route";

const ATTENDANCE = { module: "M49", permission: "m49.attendance.read" } as const;
const LEAVE = { module: "M49", permission: "m49.leave.request" } as const;

function ownStaffProfileId(viewer: Viewer): string | null {
  return (
    ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
      (profile) => profile.kind === "staff" && profile.personId === viewer.personId,
    )?.id ?? null
  );
}

function canSeeAllAttendance(viewer: Viewer): boolean {
  return viewer.permissions.has("m49.policy.manage");
}

function canSeeAllLeave(viewer: Viewer): boolean {
  return viewer.permissions.has("m49.policy.manage") || viewer.permissions.has("m49.leave.approve");
}

function filterByStaffScope<
  T extends { readonly tenantId: string; readonly staffProfileId: string },
>(rows: readonly T[], ctx: RouteContext, canSeeAll: boolean): T[] {
  const tenantRows = ofTenant(rows, ctx.viewer.tenantId);
  const requested = param(ctx.url, "staffProfileId");
  if (canSeeAll) {
    if (requested === null) return tenantRows;
    const exists = ofTenant(mockDb.roleProfiles, ctx.viewer.tenantId).some(
      (profile) => profile.kind === "staff" && profile.id === requested,
    );
    if (!exists) throw new ApiFailure("not_found");
    return tenantRows.filter((row) => row.staffProfileId === requested);
  }
  const ownId = ownStaffProfileId(ctx.viewer);
  if (requested !== null && (ownId === null || requested !== ownId)) {
    throw new ApiFailure("not_found");
  }
  if (ownId === null) return [];
  return tenantRows.filter((row) => row.staffProfileId === ownId);
}

function redactLeaveRequest(row: StaffLeaveRequest, viewer: Viewer): StaffLeaveRequest {
  const isOwner = row.staffProfileId === ownStaffProfileId(viewer);
  if (isOwner || viewer.permissions.has("m49.leave.approve")) return row;
  return { ...row, reason: null, document: null };
}

export const m49Handlers = [
  get("/shifts", ATTENDANCE, (ctx) =>
    list(ctx, ofTenant(mockDb.shifts, ctx.viewer.tenantId), pageSchema(ShiftSchema)),
  ),
  get("/shift-assignments", ATTENDANCE, (ctx) =>
    list(
      ctx,
      filterByStaffScope(mockDb.shiftAssignments, ctx, canSeeAllAttendance(ctx.viewer)),
      pageSchema(ShiftAssignmentSchema),
    ),
  ),
  get("/staff-clock-events", ATTENDANCE, (ctx) =>
    list(
      ctx,
      filterByStaffScope(mockDb.staffClockEvents, ctx, canSeeAllAttendance(ctx.viewer)).sort(
        newest((row) => row.at),
      ),
      pageSchema(StaffClockEventSchema),
    ),
  ),
  get("/staff-attendance-days", ATTENDANCE, (ctx) =>
    list(
      ctx,
      filterByStaffScope(mockDb.staffAttendanceDays, ctx, canSeeAllAttendance(ctx.viewer)).sort(
        newest((row) => row.date),
      ),
      pageSchema(StaffAttendanceDaySchema),
    ),
  ),
  get("/leave-types", LEAVE, (ctx) =>
    list(ctx, ofTenant(mockDb.leaveTypes, ctx.viewer.tenantId), pageSchema(LeaveTypeSchema)),
  ),
  get("/leave-policies", LEAVE, (ctx) =>
    list(ctx, ofTenant(mockDb.leavePolicies, ctx.viewer.tenantId), pageSchema(LeavePolicySchema)),
  ),
  get("/leave-balances", LEAVE, (ctx) =>
    list(
      ctx,
      filterByStaffScope(mockDb.leaveBalances, ctx, canSeeAllLeave(ctx.viewer)),
      pageSchema(LeaveBalanceSchema),
    ),
  ),
  get("/staff-leave-requests", LEAVE, (ctx) => {
    const status = param(ctx.url, "status");
    if (status !== null && !LeaveRequestStatusSchema.safeParse(status).success) {
      throw new ApiFailure("invalid_request");
    }
    const scoped = filterByStaffScope(mockDb.staffLeaveRequests, ctx, canSeeAllLeave(ctx.viewer))
      .filter((row) => status === null || row.status === status)
      .sort(newest((row) => row.from));
    if (status === "pending") scoped.reverse();
    const rows = scoped.map((row) => redactLeaveRequest(row, ctx.viewer));
    return list(ctx, rows, pageSchema(StaffLeaveRequestSchema));
  }),
  get("/staff-leave-requests/:id", LEAVE, (ctx) => {
    const row = found(
      ofTenant(mockDb.staffLeaveRequests, ctx.viewer.tenantId).find(
        (item) => item.id === ctx.params["id"],
      ),
    );
    if (!canSeeAllLeave(ctx.viewer) && row.staffProfileId !== ownStaffProfileId(ctx.viewer)) {
      throw new ApiFailure("not_found");
    }
    return ok(StaffLeaveRequestSchema, redactLeaveRequest(row, ctx.viewer));
  }),
];
