import {
  AidApplicationDecisionInputSchema,
  AidApplicationInputSchema,
  AidApplicationSchema,
  AidEligibilityMatchSchema,
  AidMatchDecisionInputSchema,
  type AidApplication,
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
import { ownLearnerIds } from "./m37";
import { API_BASE, found } from "./route";

/** M87 writes (NEX-428, D140, A-4, V-7): apply, submit, withdraw, review, decide, match. */

const APPLY = "m87.application.submit";
const MANAGE = "m87.aid.manage";
const INVALID = "Invalid aid field";
const WITHDRAWABLE: ReadonlySet<AidApplication["status"]> = new Set([
  "draft",
  "submitted",
  "under_review",
]);

type ReplayEntry = { readonly status: number; readonly body: JsonBodyType };

interface WriteContext {
  readonly viewer: Viewer;
  readonly now: Date;
  readonly raw: unknown;
  readonly key: () => string;
}

/** Idempotency & clientId maps keyed on `mockDb.aidApplications` so `resetMockDb()` clears them. */
const replayCache = new WeakMap<object, Map<string, ReplayEntry>>();
const clientIdCache = new WeakMap<object, Map<string, string>>();

function replays(): Map<string, ReplayEntry> {
  let map = replayCache.get(mockDb.aidApplications);
  if (!map) replayCache.set(mockDb.aidApplications, (map = new Map()));
  return map;
}

function clientIds(): Map<string, string> {
  let map = clientIdCache.get(mockDb.aidApplications);
  if (!map) clientIdCache.set(mockDb.aidApplications, (map = new Map()));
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

const fieldError = (path: string) => apiError(422, "invalid_request", [{ path, message: INVALID }]);
const invalidBody = (err: { issues: readonly { path: readonly PropertyKey[] }[] }) =>
  apiError(
    422,
    "invalid_request",
    err.issues.map((i) => ({ path: i.path.join(".") || "body", message: INVALID })),
  );

function tenantApplication(tenantId: string, id: unknown): AidApplication {
  return found(ofTenant(mockDb.aidApplications, tenantId).find((row) => row.id === id));
}

function ownApplication(viewer: Viewer, id: unknown): AidApplication {
  const own = ownLearnerIds(viewer);
  return found(
    ofTenant(mockDb.aidApplications, viewer.tenantId).find(
      (row) => row.id === id && own.has(row.learnerId),
    ),
  );
}

function activeStaffProfileId(viewer: Viewer, now: Date): string {
  const today = tenantDate(viewer.tenantId, now);
  const profile = ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
    (p) =>
      p.kind === "staff" &&
      p.personId === viewer.personId &&
      p.status === "active" &&
      p.effectiveFrom <= today &&
      (p.effectiveTo === null || p.effectiveTo >= today),
  );
  if (!profile) throw new ApiFailure("forbidden");
  return profile.id;
}

async function writeM87(
  request: Request,
  allowed: readonly string[],
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M87")) throw new ApiFailure("module_disabled");
    if (!allowed.some((perm) => viewer.permissions.has(perm))) throw new ApiFailure("forbidden");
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

function applyForAid(ctx: WriteContext): Response {
  const { tenantId, userId } = ctx.viewer;
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = AidApplicationInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const data = parsed.data;
  const dedupeKey = JSON.stringify([tenantId, userId, data.clientId]);
  const existingId = clientIds().get(dedupeKey);
  if (existingId) {
    const existing = ofTenant(mockDb.aidApplications, tenantId).find((r) => r.id === existingId);
    if (existing) return respond(key, existing, 200);
  }
  if (!ownLearnerIds(ctx.viewer).has(data.learnerId)) return fieldError("learnerId");
  const today = tenantDate(tenantId, ctx.now);
  const programme = ofTenant(mockDb.aidProgrammes, tenantId).find(
    (p) => p.id === data.programmeId && p.active && p.opensOn <= today && today <= p.closesOn,
  );
  if (!programme) return fieldError("programmeId");
  if (!ofTenant(mockDb.calendars, tenantId).some((c) => c.id === data.academicYearId)) {
    return fieldError("academicYearId");
  }
  const hasOpen = ofTenant(mockDb.aidApplications, tenantId).some(
    (a) =>
      a.learnerId === data.learnerId &&
      a.programmeId === data.programmeId &&
      a.academicYearId === data.academicYearId &&
      a.status !== "withdrawn",
  );
  if (hasOpen) throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const created = AidApplicationSchema.parse({
    id: `aid-app-${globalThis.crypto.randomUUID()}`,
    tenantId,
    programmeId: data.programmeId,
    learnerId: data.learnerId,
    academicYearId: data.academicYearId,
    status: "draft",
    statement: data.statement,
    documentFileIds: [...data.documentFileIds],
    submittedAt: null,
    decidedByStaffProfileId: null,
    decidedAt: null,
    decisionNote: null,
    createdAt: at,
    updatedAt: at,
  });
  mockDb.aidApplications.push(created);
  clientIds().set(dedupeKey, created.id);
  return respond(key, created, 201);
}

function submitApplication(ctx: WriteContext, id: unknown): Response {
  const app = ownApplication(ctx.viewer, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  if (app.status !== "draft") throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const next = AidApplicationSchema.parse({
    ...app,
    status: "submitted",
    submittedAt: at,
    updatedAt: at,
  });
  mockDb.aidApplications[mockDb.aidApplications.indexOf(app)] = next;
  return respond(key, next);
}

function withdrawApplication(ctx: WriteContext, id: unknown): Response {
  const app = ownApplication(ctx.viewer, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  if (!WITHDRAWABLE.has(app.status)) throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  // Stored AidApplicationSchema requires submittedAt !== null for every non-draft status.
  const next = AidApplicationSchema.parse({
    ...app,
    status: "withdrawn",
    submittedAt: app.submittedAt ?? at,
    updatedAt: at,
  });
  mockDb.aidApplications[mockDb.aidApplications.indexOf(app)] = next;
  return respond(key, next);
}

function reviewApplication(ctx: WriteContext, id: unknown): Response {
  const app = tenantApplication(ctx.viewer.tenantId, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  if (app.status !== "submitted") throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const next = AidApplicationSchema.parse({ ...app, status: "under_review", updatedAt: at });
  mockDb.aidApplications[mockDb.aidApplications.indexOf(app)] = next;
  return respond(key, next);
}

function decideApplication(ctx: WriteContext, id: unknown): Response {
  const staffProfileId = activeStaffProfileId(ctx.viewer, ctx.now);
  const app = tenantApplication(ctx.viewer.tenantId, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = AidApplicationDecisionInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (app.status !== "under_review") throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const next = AidApplicationSchema.parse({
    ...app,
    status: parsed.data.decision,
    decidedByStaffProfileId: staffProfileId,
    decidedAt: at,
    decisionNote: parsed.data.note,
    updatedAt: at,
  });
  mockDb.aidApplications[mockDb.aidApplications.indexOf(app)] = next;
  return respond(key, next);
}

function decideEligibilityMatch(ctx: WriteContext, id: unknown): Response {
  const staffProfileId = activeStaffProfileId(ctx.viewer, ctx.now);
  const match = found(
    ofTenant(mockDb.aidEligibilityMatches, ctx.viewer.tenantId).find((row) => row.id === id),
  );
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = AidMatchDecisionInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (match.decision !== "pending") throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const next = AidEligibilityMatchSchema.parse({
    ...match,
    decision: parsed.data.decision,
    decidedByStaffProfileId: staffProfileId,
    decidedAt: at,
  });
  mockDb.aidEligibilityMatches[mockDb.aidEligibilityMatches.indexOf(match)] = next;
  return respond(key, next);
}

const post = (
  path: string,
  allowed: readonly string[],
  fn: (ctx: WriteContext, id: unknown) => Response,
) =>
  http.post(`*${API_BASE}${path}`, ({ request, params }) =>
    writeM87(request, allowed, (c) => fn(c, params["id"])),
  );

export const m87WriteHandlers = [
  post("/aid-applications", [APPLY], (c) => applyForAid(c)),
  post("/aid-applications/:id/submit", [APPLY], submitApplication),
  post("/aid-applications/:id/withdraw", [APPLY], withdrawApplication),
  post("/aid-applications/:id/review", [MANAGE], reviewApplication),
  post("/aid-applications/:id/decision", [MANAGE], decideApplication),
  post("/aid-eligibility-matches/:id/decision", [MANAGE], decideEligibilityMatch),
];
