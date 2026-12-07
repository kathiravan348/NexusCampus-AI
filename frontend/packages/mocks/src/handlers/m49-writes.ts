import {
  LeaveBalanceSchema,
  LeaveDecisionInputSchema,
  StaffClockEventInputSchema,
  StaffClockEventSchema,
  StaffLeaveRequestInputSchema,
  StaffLeaveRequestSchema,
  type LeaveBalance,
  type StaffLeaveRequest,
} from "@nexus/contracts";
import { HttpResponse, http, type JsonBodyType } from "msw";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  ofTenant,
  readViewer,
  tenantDate,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { API_BASE, found } from "./route";

/** M49 writes (NEX-419, D140, D164): L2 clock in/out (`clientId` dedupe), L1 leave writes. */

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const INVALID_FIELD = "Invalid attendance or leave field";

type ReplayEntry = { readonly status: number; readonly body: JsonBodyType };
interface WriteContext {
  readonly viewer: Viewer;
  readonly staffProfileId: string;
  readonly now: Date;
  readonly raw: unknown;
  readonly key: () => string;
}

/** Idempotency replay map keyed per mockDb table so `resetMockDb()` clears replays too. */
const replayCache = new WeakMap<object, Map<string, ReplayEntry>>();

function replays(): Map<string, ReplayEntry> {
  const table = mockDb.staffLeaveRequests;
  let map = replayCache.get(table);
  if (!map) replayCache.set(table, (map = new Map()));
  return map;
}

function replayHit(key: string): Response | null {
  const cached = replays().get(key);
  return cached === undefined ? null : HttpResponse.json(cached.body, { status: cached.status });
}

const fieldError = (path: string) =>
  apiError(422, "invalid_request", [{ path, message: INVALID_FIELD }]);

function invalidBody(error: { issues: readonly { path: readonly PropertyKey[] }[] }): Response {
  return apiError(
    422,
    "invalid_request",
    error.issues.map((issue) => ({ path: issue.path.join(".") || "body", message: INVALID_FIELD })),
  );
}

function ownActiveStaffProfileId(viewer: Viewer, now: Date): string | null {
  const today = tenantDate(viewer.tenantId, now);
  return (
    ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
      (p) =>
        p.kind === "staff" &&
        p.personId === viewer.personId &&
        p.status === "active" &&
        p.effectiveFrom <= today &&
        (p.effectiveTo === null || p.effectiveTo >= today),
    )?.id ?? null
  );
}

function calendarDaysInclusive(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
}

function findBalance(tenantId: string, staffProfileId: string, leaveTypeId: string, from: string) {
  const year = Number(from.slice(0, 4));
  return ofTenant(mockDb.leaveBalances, tenantId).find(
    (b) => b.staffProfileId === staffProfileId && b.leaveTypeId === leaveTypeId && b.year === year,
  );
}

function adjustedBalance(balance: LeaveBalance, dPending: number, dTaken: number): LeaveBalance {
  const pending = balance.pending + dPending;
  const taken = balance.taken + dTaken;
  if (pending < 0 || taken < 0) throw new ApiFailure("conflict");
  return LeaveBalanceSchema.parse({
    ...balance,
    pending,
    taken,
    available: balance.granted + balance.carriedForward - taken - pending,
  });
}

function saveLeaveUpdate(
  row: StaffLeaveRequest,
  next: StaffLeaveRequest,
  dPending: number,
  dTaken: number,
  key: string,
): Response {
  const balance = findBalance(row.tenantId, row.staffProfileId, row.leaveTypeId, row.from);
  if (balance) {
    mockDb.leaveBalances[mockDb.leaveBalances.indexOf(balance)] = adjustedBalance(
      balance,
      dPending,
      dTaken,
    );
  }
  mockDb.staffLeaveRequests[mockDb.staffLeaveRequests.indexOf(row)] = next;
  replays().set(key, { status: 200, body: next });
  return HttpResponse.json(next);
}

async function writeM49(
  request: Request,
  permission: string,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M49")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(permission)) throw new ApiFailure("forbidden");
    const now = new Date();
    const staffProfileId = ownActiveStaffProfileId(viewer, now);
    if (staffProfileId === null) throw new ApiFailure("forbidden");
    const key = () => {
      const value = request.headers.get("Idempotency-Key")?.trim();
      if (!value) {
        throw new ApiFailure("invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      }
      return JSON.stringify([viewer.tenantId, viewer.userId, new URL(request.url).pathname, value]);
    };
    const raw: unknown = await request.json().catch(() => undefined);
    return action({ viewer, staffProfileId, now, raw, key });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

function recordClockEvent(ctx: WriteContext): Response {
  const { tenantId } = ctx.viewer;
  ctx.key();
  if (typeof ctx.raw === "object" && ctx.raw !== null && "clientId" in ctx.raw) {
    const { clientId } = ctx.raw;
    const saved = mockDb.staffClockEvents.find(
      (row) => row.tenantId === tenantId && row.clientId === clientId,
    );
    if (saved) {
      if (saved.staffProfileId !== ctx.staffProfileId) throw new ApiFailure("conflict");
      return HttpResponse.json(saved, { status: 200 });
    }
  }
  const parsed = StaffClockEventInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const input = parsed.data;
  if (Date.parse(input.at) - ctx.now.getTime() > 5 * MINUTE_MS) return fieldError("at");
  const event = StaffClockEventSchema.parse({
    ...input,
    id: `staff-clock-${globalThis.crypto.randomUUID()}`,
    tenantId,
    staffProfileId: ctx.staffProfileId,
    recordedByStaffProfileId: null,
    manualReason: null,
    geofence: "not_checked",
    createdAt: ctx.now.toISOString(),
  });
  mockDb.staffClockEvents.push(event);
  return HttpResponse.json(event, { status: 201 });
}

function applyLeave(ctx: WriteContext): Response {
  const { tenantId } = ctx.viewer;
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = StaffLeaveRequestInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const input = parsed.data;
  const leaveType = ofTenant(mockDb.leaveTypes, tenantId).find(
    (row) => row.id === input.leaveTypeId && row.active,
  );
  if (!leaveType) return fieldError("leaveTypeId");
  if (input.halfDay !== "none" && !leaveType.halfDayAllowed) return fieldError("halfDay");
  const days = input.halfDay === "none" ? calendarDaysInclusive(input.from, input.to) : 0.5;
  if (days > 365) return fieldError("to");
  const overlaps = ofTenant(mockDb.staffLeaveRequests, tenantId).some(
    (row) =>
      row.staffProfileId === ctx.staffProfileId &&
      (row.status === "pending" || row.status === "approved") &&
      row.from <= input.to &&
      input.from <= row.to,
  );
  if (overlaps) throw new ApiFailure("conflict");
  const balance = findBalance(tenantId, ctx.staffProfileId, input.leaveTypeId, input.from);
  if (!balance || balance.available < days) throw new ApiFailure("conflict");
  const nextBalance = adjustedBalance(balance, days, 0);
  const at = ctx.now.toISOString();
  const created = StaffLeaveRequestSchema.parse({
    ...input,
    id: `staff-leave-${globalThis.crypto.randomUUID()}`,
    tenantId,
    staffProfileId: ctx.staffProfileId,
    days,
    document: null,
    status: "pending",
    decidedByStaffProfileId: null,
    decidedAt: null,
    decisionNote: null,
    createdAt: at,
    updatedAt: at,
  });
  mockDb.leaveBalances[mockDb.leaveBalances.indexOf(balance)] = nextBalance;
  mockDb.staffLeaveRequests.push(created);
  replays().set(key, { status: 201, body: created });
  return HttpResponse.json(created, { status: 201 });
}

function cancelLeave(ctx: WriteContext, requestId: unknown): Response {
  const row = found(
    ofTenant(mockDb.staffLeaveRequests, ctx.viewer.tenantId).find(
      (item) => item.id === requestId && item.staffProfileId === ctx.staffProfileId,
    ),
  );
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  if (row.status !== "pending") throw new ApiFailure("conflict");
  const next = StaffLeaveRequestSchema.parse({
    ...row,
    status: "cancelled",
    updatedAt: ctx.now.toISOString(),
  });
  return saveLeaveUpdate(row, next, -row.days, 0, key);
}

function decideLeave(ctx: WriteContext, requestId: unknown): Response {
  const row = found(
    ofTenant(mockDb.staffLeaveRequests, ctx.viewer.tenantId).find((item) => item.id === requestId),
  );
  if (row.staffProfileId === ctx.staffProfileId) throw new ApiFailure("forbidden");
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = LeaveDecisionInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (row.status !== "pending") throw new ApiFailure("conflict");
  const { decision, note } = parsed.data;
  const at = ctx.now.toISOString();
  const next = StaffLeaveRequestSchema.parse({
    ...row,
    status: decision,
    decidedByStaffProfileId: ctx.staffProfileId,
    decidedAt: at,
    decisionNote: note,
    updatedAt: at,
  });
  return saveLeaveUpdate(row, next, -row.days, decision === "approved" ? row.days : 0, key);
}

export const m49WriteHandlers = [
  http.post(`*${API_BASE}/staff-clock-events`, ({ request }) =>
    writeM49(request, "m49.attendance.clock", recordClockEvent),
  ),
  http.post(`*${API_BASE}/staff-leave-requests`, ({ request }) =>
    writeM49(request, "m49.leave.request", applyLeave),
  ),
  http.post(`*${API_BASE}/staff-leave-requests/:id/cancel`, ({ request, params }) =>
    writeM49(request, "m49.leave.request", (ctx) => cancelLeave(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/staff-leave-requests/:id/decision`, ({ request, params }) =>
    writeM49(request, "m49.leave.approve", (ctx) => decideLeave(ctx, params["id"])),
  ),
];
