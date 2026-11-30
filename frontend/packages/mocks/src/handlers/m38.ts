import {
  AccommodationSchema,
  GoalProgressInputSchema,
  GoalProgressSchema,
  SupportGoalSchema,
  SupportPlanSchema,
  SupportSessionInputSchema,
  SupportSessionSchema,
  pageSchema,
  type GoalProgress,
  type SupportPlan,
  type SupportSession,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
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
import { API_BASE, found, get, list, ok, param } from "./route";

const M = { module: "M38", permission: "m38.plan.read" } as const;

function m38Access(viewer: Viewer) {
  const { tenantId, personId, permissions } = viewer;
  const manage = permissions.has("m38.plan.manage");
  const staffIds = new Set(
    ofTenant(mockDb.roleProfiles, tenantId)
      .filter((row) => row.kind === "staff" && row.personId === personId)
      .map((row) => row.id),
  );
  const plans = ofTenant(mockDb.supportPlans, tenantId).filter(
    (plan) =>
      manage ||
      staffIds.has(plan.coordinatorStaffProfileId) ||
      plan.teamStaffProfileIds.some((id) => staffIds.has(id)),
  );
  const learnerIds = manage
    ? new Set(ofTenant(mockDb.learners, tenantId).map((row) => row.id))
    : new Set(plans.map((plan) => plan.learnerId));
  const checkLearner = (id: string) => {
    if (!learnerIds.has(id)) throw new ApiFailure("not_found");
  };
  const planById = (id: string | undefined) => found(plans.find((plan) => plan.id === id));
  return { plans, checkLearner, planById };
}

type SupportRecord = SupportSession | GoalProgress;

interface RecordContext {
  plan: SupportPlan;
  staffId: string;
  today: string;
}

const recordKeys = new WeakMap<SupportRecord, string>();
const INVALID_FIELD = "Invalid support record field";

function invalidFields(paths: string[]): Response {
  return apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message: INVALID_FIELD })),
  );
}

function planGoal(plan: SupportPlan, goalId: string | undefined) {
  return mockDb.supportGoals.find(
    (row) => row.tenantId === plan.tenantId && row.planId === plan.id && row.id === goalId,
  );
}

async function recordSupport<T extends SupportRecord>(
  request: Request,
  planId: string,
  records: T[],
  create: (raw: unknown, context: RecordContext) => T | Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, M.module)) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(M.permission)) throw new ApiFailure("forbidden");

    const today = tenantDate(viewer.tenantId);
    const staff = ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
      (row) =>
        row.kind === "staff" &&
        row.personId === viewer.personId &&
        row.status === "active" &&
        row.effectiveFrom <= today &&
        (row.effectiveTo === null || row.effectiveTo >= today),
    );
    if (!staff) throw new ApiFailure("forbidden");

    const plan = m38Access(viewer).planById(planId);
    const key = request.headers.get("Idempotency-Key")?.trim();
    if (!key) {
      throw new ApiFailure("invalid_request", [
        { path: "Idempotency-Key", message: "Idempotency-Key is required" },
      ]);
    }
    if (plan.status !== "active") throw new ApiFailure("conflict");

    const replayKey = JSON.stringify([
      viewer.tenantId,
      viewer.userId,
      new URL(request.url).pathname,
      key,
    ]);
    const raw: unknown = await request.json().catch(() => undefined);
    const saved = records.find((row) => recordKeys.get(row) === replayKey);
    if (saved) return HttpResponse.json(saved, { status: 200 });

    const record = create(raw, { plan, staffId: staff.id, today });
    if (record instanceof Response) return record;

    records.push(record);
    recordKeys.set(record, replayKey);
    return HttpResponse.json(record, { status: 201 });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

function createSupportSession(raw: unknown, { plan, staffId, today }: RecordContext) {
  const parsed = SupportSessionInputSchema.safeParse(raw);
  if (!parsed.success) {
    return invalidFields(parsed.error.issues.map((issue) => issue.path.join(".")));
  }
  const input = parsed.data;
  if (input.goalId !== null && planGoal(plan, input.goalId)?.status !== "active") {
    return invalidFields(["goalId"]);
  }
  if (input.date < plan.startOn || input.date > today) return invalidFields(["date"]);

  return SupportSessionSchema.parse({
    ...input,
    id: `support-session-${globalThis.crypto.randomUUID()}`,
    tenantId: plan.tenantId,
    planId: plan.id,
    deliveredByStaffProfileId: staffId,
  });
}

function createGoalProgress(raw: unknown, { plan, staffId, today }: RecordContext, goalId: string) {
  const goal = found(planGoal(plan, goalId));
  if (goal.status !== "active") throw new ApiFailure("conflict");

  const parsed = GoalProgressInputSchema.safeParse(raw);
  if (!parsed.success) {
    return invalidFields(parsed.error.issues.map((issue) => issue.path.join(".")));
  }
  const input = parsed.data;
  if (input.recordedOn < plan.startOn || input.recordedOn > today) {
    return invalidFields(["recordedOn"]);
  }

  return GoalProgressSchema.parse({
    ...input,
    id: `goal-progress-${globalThis.crypto.randomUUID()}`,
    tenantId: plan.tenantId,
    goalId: goal.id,
    recordedByStaffProfileId: staffId,
  });
}

export const m38Handlers = [
  http.post(`*${API_BASE}/support-plans/:id/sessions`, ({ request, params }) =>
    recordSupport(request, String(params["id"]), mockDb.supportSessions, createSupportSession),
  ),
  http.post(`*${API_BASE}/support-plans/:id/goals/:goalId/progress`, ({ request, params }) =>
    recordSupport(request, String(params["id"]), mockDb.goalProgress, (raw, context) =>
      createGoalProgress(raw, context, String(params["goalId"])),
    ),
  ),
  get("/support-plans", M, (ctx) => {
    const { plans, checkLearner } = m38Access(ctx.viewer);
    const learnerId = param(ctx.url, "learnerId");
    if (learnerId !== null) checkLearner(learnerId);
    const rows = plans.filter((plan) => learnerId === null || plan.learnerId === learnerId);
    return list(ctx, rows, pageSchema(SupportPlanSchema));
  }),
  get("/support-plans/:id", M, (ctx) =>
    ok(SupportPlanSchema, m38Access(ctx.viewer).planById(ctx.params["id"])),
  ),
  get("/support-plans/:id/goals", M, (ctx) => {
    const plan = m38Access(ctx.viewer).planById(ctx.params["id"]);
    const rows = ofTenant(mockDb.supportGoals, ctx.viewer.tenantId).filter(
      (row) => row.planId === plan.id,
    );
    return list(ctx, rows, pageSchema(SupportGoalSchema));
  }),
  get("/support-plans/:id/accommodations", M, (ctx) => {
    const plan = m38Access(ctx.viewer).planById(ctx.params["id"]);
    const rows = ofTenant(mockDb.accommodations, ctx.viewer.tenantId).filter(
      (row) => row.planId === plan.id,
    );
    return list(ctx, rows, pageSchema(AccommodationSchema));
  }),
  get("/support-plans/:id/sessions", M, (ctx) => {
    const plan = m38Access(ctx.viewer).planById(ctx.params["id"]);
    const rows = ofTenant(mockDb.supportSessions, ctx.viewer.tenantId).filter(
      (row) => row.planId === plan.id,
    );
    return list(ctx, rows, pageSchema(SupportSessionSchema));
  }),
  get("/support-plans/:id/progress", M, (ctx) => {
    const plan = m38Access(ctx.viewer).planById(ctx.params["id"]);
    const goalIds = new Set(
      ofTenant(mockDb.supportGoals, ctx.viewer.tenantId)
        .filter((row) => row.planId === plan.id)
        .map((row) => row.id),
    );
    const rows = ofTenant(mockDb.goalProgress, ctx.viewer.tenantId).filter((row) =>
      goalIds.has(row.goalId),
    );
    return list(ctx, rows, pageSchema(GoalProgressSchema));
  }),
];
