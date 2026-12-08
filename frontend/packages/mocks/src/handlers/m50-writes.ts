import {
  StaffGoalInputSchema,
  StaffGoalSchema,
  StaffGoalStatusInputSchema,
  StaffGoalStatusSchema,
  StaffObservationInputSchema,
  StaffObservationSchema,
  type StaffGoalStatus,
} from "@nexus/contracts";
import { HttpResponse, http, type JsonBodyType } from "msw";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  readViewer,
  tenantDate,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { API_BASE, found } from "./route";

interface WriteContext {
  readonly tenantId: string;
  readonly staffProfileId: string;
  readonly manager: boolean;
  readonly now: string;
  readonly raw: unknown;
}

interface ReplayEntry {
  readonly staffProfileId: string;
  readonly manager: boolean;
  readonly status: number;
  readonly body: JsonBodyType;
}

// resetMockDb replaces its tables, which also discards the replay history.
const replayCache = new WeakMap<object, Map<string, ReplayEntry>>();

export function invalidAppraisalField(...paths: string[]): Response {
  return apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid appraisal field" })),
  );
}

export function invalidAppraisalBody(error: {
  issues: readonly { path: readonly PropertyKey[] }[];
}) {
  return invalidAppraisalField(...error.issues.map(({ path }) => path.join(".") || "body"));
}

export function postAppraisal(
  path: string,
  action: (ctx: WriteContext, id: unknown) => JsonBodyType | Response,
  status = 200,
) {
  return http.post(`*${API_BASE}${path}`, async ({ request, params }) => {
    const early = await applyScenario(readScenario(request));
    if (early) return early;
    try {
      const viewer = readViewer(request);
      const { tenantId, userId, personId, permissions } = viewer;
      if (!entitled(tenantId, "M50")) throw new ApiFailure("module_disabled");
      const manager = permissions.has("m50.appraisal.manage");
      if (!manager && !permissions.has("m50.appraisal.read")) throw new ApiFailure("forbidden");

      const now = new Date();
      const today = tenantDate(tenantId, now);
      const profile = mockDb.roleProfiles.find(
        (p) =>
          p.tenantId === tenantId &&
          p.kind === "staff" &&
          p.personId === personId &&
          p.status === "active" &&
          p.effectiveFrom <= today &&
          (p.effectiveTo === null || p.effectiveTo >= today),
      );
      if (!profile) throw new ApiFailure("forbidden");

      const value = request.headers.get("Idempotency-Key")?.trim();
      if (!value) {
        throw new ApiFailure("invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      }
      const key = JSON.stringify([tenantId, userId, new URL(request.url).pathname, value]);
      const raw: unknown = await request.json().catch(() => undefined);
      const table = mockDb.staffGoals;
      let replays = replayCache.get(table);
      if (!replays) replayCache.set(table, (replays = new Map()));

      const cached = replays.get(key);
      if (cached) {
        if (cached.staffProfileId !== profile.id || (cached.manager && !manager)) {
          throw new ApiFailure("forbidden");
        }
        return HttpResponse.json(cached.body, { status: cached.status });
      }
      const body = action(
        { tenantId, staffProfileId: profile.id, manager, now: now.toISOString(), raw },
        params["id"],
      );
      if (body instanceof Response) return body;
      replays.set(key, { staffProfileId: profile.id, manager, status, body });
      return HttpResponse.json(body, { status });
    } catch (error) {
      if (error instanceof ApiFailure) return failureResponse(error);
      // Schema failures on stored records must not expose appraisal fields.
      return apiError(500, "internal");
    }
  });
}

export function appraisalRecord<T extends { id: string; tenantId: string }>(
  table: readonly T[],
  tenantId: string,
  id: unknown,
): T {
  return found(table.find((row) => row.tenantId === tenantId && row.id === id));
}

export function ownsEmployment(ctx: WriteContext, employmentId: string): boolean {
  return mockDb.staffEmployments.some(
    (row) =>
      row.tenantId === ctx.tenantId &&
      row.id === employmentId &&
      row.staffProfileId === ctx.staffProfileId,
  );
}

export function replaceAppraisalRecord<T>(table: T[], row: T, next: T): T {
  table[table.indexOf(row)] = next;
  return next;
}

export function appraisalTimestamp(now: string, previous: string): string {
  return Date.parse(now) >= Date.parse(previous) ? now : previous;
}

const goalTransitions: Partial<Record<StaffGoalStatus, readonly StaffGoalStatus[]>> = {
  draft: ["agreed", "dropped"],
  agreed: ["achieved", "partly_achieved", "not_achieved", "dropped"],
};

// Returning to draft is a state conflict (NEX-423).
const GoalTransitionSchema = StaffGoalStatusInputSchema.extend({ status: StaffGoalStatusSchema });

function createGoal(ctx: WriteContext) {
  const input = StaffGoalInputSchema.safeParse(ctx.raw);
  if (!input.success) return invalidAppraisalBody(input.error);
  const { staffEmploymentId, appraisalCycleId } = input.data;
  appraisalRecord(mockDb.staffEmployments, ctx.tenantId, staffEmploymentId);
  if (!ctx.manager && !ownsEmployment(ctx, staffEmploymentId)) throw new ApiFailure("forbidden");
  if (appraisalCycleId !== null) {
    const cycle = appraisalRecord(mockDb.appraisalCycles, ctx.tenantId, appraisalCycleId);
    if (cycle.status === "closed") throw new ApiFailure("conflict");
  }
  const goal = StaffGoalSchema.parse({
    ...input.data,
    id: globalThis.crypto.randomUUID(),
    tenantId: ctx.tenantId,
    status: "draft",
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  mockDb.staffGoals.push(goal);
  return goal;
}

function recordObservation(ctx: WriteContext) {
  if (!ctx.manager) throw new ApiFailure("forbidden");
  const input = StaffObservationInputSchema.safeParse(ctx.raw);
  if (!input.success) return invalidAppraisalBody(input.error);
  const { observedStaffProfileId, classGroupId } = input.data;
  if (observedStaffProfileId === ctx.staffProfileId) {
    return invalidAppraisalField("observedStaffProfileId");
  }
  const observed = appraisalRecord(mockDb.roleProfiles, ctx.tenantId, observedStaffProfileId);
  if (observed.kind !== "staff") throw new ApiFailure("not_found");
  if (classGroupId !== null) appraisalRecord(mockDb.classGroups, ctx.tenantId, classGroupId);
  const observation = StaffObservationSchema.parse({
    ...input.data,
    id: globalThis.crypto.randomUUID(),
    tenantId: ctx.tenantId,
    observerStaffProfileId: ctx.staffProfileId,
    status: "draft",
    sharedAt: null,
    acknowledgedAt: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  mockDb.staffObservations.push(observation);
  return observation;
}

export const m50WriteHandlers = [
  postAppraisal("/staff-goals", createGoal, 201),
  postAppraisal("/staff-goals/:id/status", (ctx, id) => {
    const row = appraisalRecord(mockDb.staffGoals, ctx.tenantId, id);
    if (!ctx.manager) {
      throw new ApiFailure(ownsEmployment(ctx, row.staffEmploymentId) ? "forbidden" : "not_found");
    }
    const input = GoalTransitionSchema.safeParse(ctx.raw);
    if (!input.success) return invalidAppraisalBody(input.error);
    const { status } = input.data;
    if (!goalTransitions[row.status]?.includes(status)) throw new ApiFailure("conflict");
    const next = StaffGoalSchema.parse({
      ...row,
      status,
      updatedAt: appraisalTimestamp(ctx.now, row.updatedAt),
    });
    return replaceAppraisalRecord(mockDb.staffGoals, row, next);
  }),
  postAppraisal("/staff-observations", recordObservation, 201),
  postAppraisal("/staff-observations/:id/share", (ctx, id) =>
    transitionObservation(ctx, id, "shared"),
  ),
  postAppraisal("/staff-observations/:id/acknowledge", (ctx, id) =>
    transitionObservation(ctx, id, "acknowledged"),
  ),
];

function transitionObservation(ctx: WriteContext, id: unknown, status: "shared" | "acknowledged") {
  const row = appraisalRecord(mockDb.staffObservations, ctx.tenantId, id);
  const observer = row.observerStaffProfileId === ctx.staffProfileId;
  const observed = row.observedStaffProfileId === ctx.staffProfileId;
  if (!ctx.manager && !observer && !(observed && row.status !== "draft")) {
    throw new ApiFailure("not_found");
  }
  const sharing = status === "shared";
  if (sharing ? !observer : !observed) throw new ApiFailure("forbidden");
  if (row.status !== (sharing ? "draft" : "shared")) throw new ApiFailure("conflict");
  const updatedAt = appraisalTimestamp(ctx.now, row.updatedAt);
  const at = appraisalTimestamp(updatedAt, row.sharedAt ?? updatedAt);
  const next = StaffObservationSchema.parse({
    ...row,
    status,
    sharedAt: sharing ? at : row.sharedAt,
    acknowledgedAt: sharing ? null : at,
    updatedAt: at,
  });
  return replaceAppraisalRecord(mockDb.staffObservations, row, next);
}
