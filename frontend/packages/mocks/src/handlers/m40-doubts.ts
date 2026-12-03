import {
  DoubtAnswerInputSchema,
  DoubtAnswerSchema,
  DoubtSchema,
  WeakTopicPlanSchema,
  type Doubt,
  type DoubtAnswer,
  type WeakTopicPlan,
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
import { API_BASE, found } from "./route";

/**
 * M40 staff writes (NEX-308, D107): answer a doubt, mark an AI answer as checked, close a doubt and share an AI
 * weak-topic plan (a human action, A-4). Staff only: learners and families have no M40 access (D94).
 */

const READ = "m40.series.read";
const ANSWER = "m40.doubt.answer";
const INVALID_FIELD = "Invalid test prep field";

type Profile = (typeof mockDb.roleProfiles)[number];
type WriteRow = Doubt | DoubtAnswer | WeakTopicPlan;
const writeKeys = new WeakMap<WriteRow, Set<string>>();

interface WriteContext {
  viewer: Viewer;
  staffId: string;
  now: string;
  raw: unknown;
  key: () => string;
}

function isActiveStaff(row: Profile, personId: string, today: string): boolean {
  return (
    row.kind === "staff" &&
    row.personId === personId &&
    row.status === "active" &&
    row.effectiveFrom <= today &&
    (row.effectiveTo === null || row.effectiveTo >= today)
  );
}

function invalidBody(error: { issues: readonly { path: readonly PropertyKey[] }[] }): Response {
  const details = error.issues.map((issue) => ({
    path: issue.path.join(".") || "body",
    message: INVALID_FIELD,
  }));
  return apiError(422, "invalid_request", details);
}

/** Swaps `previous` for `next` in its table and stores the replay key on the new row. */
function replace<T extends WriteRow>(rows: T[], previous: T, next: T, key?: string): T {
  const keys = writeKeys.get(previous) ?? new Set<string>();
  if (key !== undefined) keys.add(key);
  writeKeys.set(next, keys);
  rows[rows.indexOf(previous)] = next;
  return next;
}

async function writeM40(
  request: Request,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M40")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(READ)) throw new ApiFailure("forbidden");
    const now = new Date();
    const today = tenantDate(viewer.tenantId, now);
    const staff = ofTenant(mockDb.roleProfiles, viewer.tenantId).find((row) =>
      isActiveStaff(row, viewer.personId, today),
    );
    if (!viewer.permissions.has(ANSWER) || !staff) throw new ApiFailure("forbidden");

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
    return action({ viewer, staffId: staff.id, now: now.toISOString(), raw, key });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

function doubtOf(ctx: WriteContext, doubtId: unknown): Doubt {
  return found(ofTenant(mockDb.doubts, ctx.viewer.tenantId).find((row) => row.id === doubtId));
}

function answerDoubt(ctx: WriteContext, doubtId: unknown): Response {
  const doubt = doubtOf(ctx, doubtId);
  const key = ctx.key();
  const saved = mockDb.doubtAnswers.find((row) => writeKeys.get(row)?.has(key));
  if (saved) return HttpResponse.json(saved);

  const parsed = DoubtAnswerInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (doubt.status === "closed") throw new ApiFailure("conflict");

  const answer = DoubtAnswerSchema.parse({
    id: `dba-${globalThis.crypto.randomUUID()}`,
    tenantId: ctx.viewer.tenantId,
    doubtId: doubt.id,
    kind: "staff",
    text: parsed.data.text,
    aiGenerated: false,
    tier: null,
    sources: [],
    answeredByStaffProfileId: ctx.staffId,
    verifiedByStaffProfileId: null,
    createdAt: ctx.now,
  });
  writeKeys.set(answer, new Set([key]));
  mockDb.doubtAnswers.push(answer);
  replace(mockDb.doubts, doubt, DoubtSchema.parse({ ...doubt, status: "answered" }));
  return HttpResponse.json(answer, { status: 201 });
}

function verifyAnswer(ctx: WriteContext, doubtId: unknown, answerId: unknown): Response {
  const doubt = doubtOf(ctx, doubtId);
  const answer = found(
    ofTenant(mockDb.doubtAnswers, ctx.viewer.tenantId).find(
      (row) => row.id === answerId && row.doubtId === doubt.id,
    ),
  );
  const key = ctx.key();
  if (writeKeys.get(answer)?.has(key)) return HttpResponse.json(answer);
  if (answer.kind !== "ai" || answer.verifiedByStaffProfileId !== null) {
    throw new ApiFailure("conflict");
  }
  const verified = DoubtAnswerSchema.parse({ ...answer, verifiedByStaffProfileId: ctx.staffId });
  return HttpResponse.json(replace(mockDb.doubtAnswers, answer, verified, key));
}

function closeDoubt(ctx: WriteContext, doubtId: unknown): Response {
  const doubt = doubtOf(ctx, doubtId);
  const key = ctx.key();
  if (writeKeys.get(doubt)?.has(key)) return HttpResponse.json(doubt);
  if (doubt.status === "closed") throw new ApiFailure("conflict");
  const closed = DoubtSchema.parse({ ...doubt, status: "closed" });
  return HttpResponse.json(replace(mockDb.doubts, doubt, closed, key));
}

function sharePlan(ctx: WriteContext, planId: unknown): Response {
  const plan = found(
    ofTenant(mockDb.weakTopicPlans, ctx.viewer.tenantId).find((row) => row.id === planId),
  );
  const key = ctx.key();
  if (writeKeys.get(plan)?.has(key)) return HttpResponse.json(plan);
  if (plan.status !== "draft") throw new ApiFailure("conflict");
  const shared = WeakTopicPlanSchema.parse({
    ...plan,
    status: "shared",
    sharedByStaffProfileId: ctx.staffId,
    sharedAt: ctx.now,
  });
  return HttpResponse.json(replace(mockDb.weakTopicPlans, plan, shared, key));
}

export const m40DoubtHandlers = [
  http.post(`*${API_BASE}/doubts/:id/answers`, ({ request, params }) =>
    writeM40(request, (ctx) => answerDoubt(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/doubts/:doubtId/answers/:answerId/verify`, ({ request, params }) =>
    writeM40(request, (ctx) => verifyAnswer(ctx, params["doubtId"], params["answerId"])),
  ),
  http.post(`*${API_BASE}/doubts/:id/close`, ({ request, params }) =>
    writeM40(request, (ctx) => closeDoubt(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/weak-topic-plans/:id/share`, ({ request, params }) =>
    writeM40(request, (ctx) => sharePlan(ctx, params["id"])),
  ),
];
