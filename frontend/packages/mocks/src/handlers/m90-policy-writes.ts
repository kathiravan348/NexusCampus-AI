import {
  PolicyAcknowledgementInputSchema,
  PolicyAcknowledgementSchema,
  PolicyVersionApproveInputSchema,
  PolicyVersionSchema,
  type PolicyAcknowledgementSubject,
  type PolicyAudience,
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

/** M90 policy writes (NEX-430, D140, V-2, V-7): version approval and self acknowledgement. */

const POLICY_MANAGE = "m90.policy.manage";
const POLICY_ACKNOWLEDGE = "m90.policy.acknowledge";
const INVALID = "Invalid policy field";
const STAFF_AUDIENCES: ReadonlySet<PolicyAudience> = new Set([
  "all_staff",
  "teaching_staff",
  "governors",
]);

type ReplayEntry = { readonly status: number; readonly body: JsonBodyType };

interface WriteContext {
  readonly viewer: Viewer;
  readonly now: Date;
  readonly raw: unknown;
  readonly key: () => string;
}

/** Idempotency map keyed on `mockDb.policyVersions` so `resetMockDb()` clears it. */
const replayCache = new WeakMap<object, Map<string, ReplayEntry>>();

function replays(): Map<string, ReplayEntry> {
  let map = replayCache.get(mockDb.policyVersions);
  if (!map) replayCache.set(mockDb.policyVersions, (map = new Map()));
  return map;
}

const replayHit = (key: string) => {
  const hit = replays().get(key);
  return hit ? HttpResponse.json(hit.body, { status: hit.status }) : null;
};

const respond = (key: string, body: JsonBodyType, status = 200) => {
  replays().set(key, { status, body });
  return HttpResponse.json(body, { status });
};

const invalidBody = (err: { issues: readonly { path: readonly PropertyKey[] }[] }) =>
  apiError(
    422,
    "invalid_request",
    err.issues.map((i) => ({ path: i.path.join(".") || "body", message: INVALID })),
  );

function addMonthsIso(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function activeRoleProfileId(viewer: Viewer, kind: "staff" | "guardian", now: Date): string | null {
  const today = tenantDate(viewer.tenantId, now);
  const profile = ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
    (p) =>
      p.kind === kind &&
      p.personId === viewer.personId &&
      p.status === "active" &&
      p.effectiveFrom <= today &&
      (p.effectiveTo === null || p.effectiveTo >= today),
  );
  return profile?.id ?? null;
}

function activeStaffProfileId(viewer: Viewer, now: Date): string {
  const id = activeRoleProfileId(viewer, "staff", now);
  if (!id) throw new ApiFailure("forbidden");
  return id;
}

function activeLearnerId(viewer: Viewer, now: Date): string | null {
  const today = tenantDate(viewer.tenantId, now);
  const learnerProfiles = new Set(
    ofTenant(mockDb.roleProfiles, viewer.tenantId)
      .filter(
        (p) =>
          p.kind === "learner" &&
          p.personId === viewer.personId &&
          p.status === "active" &&
          p.effectiveFrom <= today &&
          (p.effectiveTo === null || p.effectiveTo >= today),
      )
      .map((p) => p.id),
  );
  const learner = ofTenant(mockDb.learners, viewer.tenantId).find(
    (row) =>
      row.personId === viewer.personId &&
      (row.status === "enrolled" || row.status === "on_leave") &&
      learnerProfiles.has(row.roleProfileId),
  );
  return learner?.id ?? null;
}

function resolveSubject(
  viewer: Viewer,
  audiences: readonly PolicyAudience[],
  now: Date,
): PolicyAcknowledgementSubject {
  if (audiences.some((a) => STAFF_AUDIENCES.has(a))) {
    const id = activeRoleProfileId(viewer, "staff", now);
    if (id) return { kind: "staff", id };
  }
  if (audiences.includes("learners")) {
    const id = activeLearnerId(viewer, now);
    if (id) return { kind: "learner", id };
  }
  if (audiences.includes("guardians")) {
    const id = activeRoleProfileId(viewer, "guardian", now);
    if (id) return { kind: "guardian", id };
  }
  throw new ApiFailure("forbidden");
}

async function writePolicy(
  request: Request,
  permission: string,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M90")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(permission)) throw new ApiFailure("forbidden");
    const now = new Date();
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
    return action({ viewer, now, raw, key });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

function approvePolicyVersion(ctx: WriteContext, id: unknown): Response {
  const staffProfileId = activeStaffProfileId(ctx.viewer, ctx.now);
  const { tenantId } = ctx.viewer;
  const version = found(ofTenant(mockDb.policyVersions, tenantId).find((v) => v.id === id));
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = PolicyVersionApproveInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (version.status !== "draft") throw new ApiFailure("conflict");
  if (parsed.data.approvingBodyId !== null) {
    found(
      ofTenant(mockDb.governanceBodies, tenantId).find((b) => b.id === parsed.data.approvingBodyId),
    );
  }
  const policy = found(ofTenant(mockDb.policies, tenantId).find((p) => p.id === version.policyId));
  const at = ctx.now.toISOString();
  const nextReviewOn =
    parsed.data.nextReviewOn ?? addMonthsIso(parsed.data.effectiveFrom, policy.reviewEveryMonths);
  const next = PolicyVersionSchema.parse({
    ...version,
    status: "approved",
    approvedByStaffProfileId: staffProfileId,
    approvedAt: at,
    approvingBodyId: parsed.data.approvingBodyId,
    effectiveFrom: parsed.data.effectiveFrom,
    nextReviewOn,
    updatedAt: at,
  });
  const superseded = ofTenant(mockDb.policyVersions, tenantId)
    .filter(
      (v) => v.policyId === version.policyId && v.id !== version.id && v.status === "approved",
    )
    .map((prev) => ({
      prev,
      next: PolicyVersionSchema.parse({ ...prev, status: "superseded", updatedAt: at }),
    }));
  for (const item of superseded) {
    mockDb.policyVersions[mockDb.policyVersions.indexOf(item.prev)] = item.next;
  }
  mockDb.policyVersions[mockDb.policyVersions.indexOf(version)] = next;
  return respond(key, next);
}

function acknowledgePolicy(ctx: WriteContext): Response {
  const { tenantId } = ctx.viewer;
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = PolicyAcknowledgementInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const data = parsed.data;
  const version = found(
    ofTenant(mockDb.policyVersions, tenantId).find((v) => v.id === data.policyVersionId),
  );
  const policy = found(ofTenant(mockDb.policies, tenantId).find((p) => p.id === version.policyId));
  if (!policy.active || version.status !== "approved" || !version.acknowledgementRequired) {
    throw new ApiFailure("conflict");
  }
  const subject = resolveSubject(ctx.viewer, version.audiences, ctx.now);
  const existing = ofTenant(mockDb.policyAcknowledgements, tenantId).find(
    (row) =>
      row.policyVersionId === version.id &&
      row.subject.kind === subject.kind &&
      row.subject.id === subject.id,
  );
  if (existing) {
    if (existing.clientId === data.clientId) return respond(key, existing, 200);
    throw new ApiFailure("conflict");
  }
  const at = ctx.now.toISOString();
  const created = PolicyAcknowledgementSchema.parse({
    id: `pa-${globalThis.crypto.randomUUID()}`,
    tenantId,
    policyVersionId: version.id,
    subject,
    acknowledgedAt: at,
    clientId: data.clientId,
    createdAt: at,
  });
  mockDb.policyAcknowledgements.push(created);
  return respond(key, created, 201);
}

const post = (path: string, permission: string, fn: (ctx: WriteContext, id: unknown) => Response) =>
  http.post(`*${API_BASE}${path}`, ({ request, params }) =>
    writePolicy(request, permission, (c) => fn(c, params["id"])),
  );

export const m90PolicyWriteHandlers = [
  post("/policy-versions/:id/approve", POLICY_MANAGE, approvePolicyVersion),
  post("/policy-acknowledgements", POLICY_ACKNOWLEDGE, (c) => acknowledgePolicy(c)),
];
