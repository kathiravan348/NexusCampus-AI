import {
  ArchiveLegalHoldInputSchema,
  ArchiveRecordSchema,
  StatutoryReturnOutcomeInputSchema,
  StatutoryReturnRunInputSchema,
  StatutoryReturnRunSchema,
  StatutoryReturnSubmitInputSchema,
  type ArchiveRecord,
  type StatutoryReturnRun,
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

/** M88 writes (NEX-429, D140, A-4, V-7): statutory return runs and archive legal hold. */

const RETURN_MANAGE = "m88.return.manage";
const ARCHIVE_MANAGE = "m88.archive.manage";
const INVALID = "Invalid statutory return or archive field";
const VALIDATABLE: ReadonlySet<StatutoryReturnRun["status"]> = new Set(["draft", "needs_fixes"]);

type ReplayEntry = { readonly status: number; readonly body: JsonBodyType };

interface WriteContext {
  readonly viewer: Viewer;
  readonly now: Date;
  readonly raw: unknown;
  readonly key: () => string;
}

/** Idempotency & clientId maps keyed on `mockDb.statutoryReturnRuns` so `resetMockDb()` clears them. */
const replayCache = new WeakMap<object, Map<string, ReplayEntry>>();
const clientIdCache = new WeakMap<object, Map<string, string>>();

function replays(): Map<string, ReplayEntry> {
  let map = replayCache.get(mockDb.statutoryReturnRuns);
  if (!map) replayCache.set(mockDb.statutoryReturnRuns, (map = new Map()));
  return map;
}

function clientIds(): Map<string, string> {
  let map = clientIdCache.get(mockDb.statutoryReturnRuns);
  if (!map) clientIdCache.set(mockDb.statutoryReturnRuns, (map = new Map()));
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

function tenantRun(tenantId: string, id: unknown): StatutoryReturnRun {
  return found(ofTenant(mockDb.statutoryReturnRuns, tenantId).find((row) => row.id === id));
}

function tenantArchiveRecord(tenantId: string, id: unknown): ArchiveRecord {
  return found(ofTenant(mockDb.archiveRecords, tenantId).find((row) => row.id === id));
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

async function writeM88(
  request: Request,
  permission: string,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M88")) throw new ApiFailure("module_disabled");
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

function startReturnRun(ctx: WriteContext): Response {
  const staffProfileId = activeStaffProfileId(ctx.viewer, ctx.now);
  const { tenantId, userId } = ctx.viewer;
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = StatutoryReturnRunInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const data = parsed.data;
  const dedupeKey = JSON.stringify([tenantId, userId, data.clientId]);
  const existingId = clientIds().get(dedupeKey);
  if (existingId) {
    const existing = ofTenant(mockDb.statutoryReturnRuns, tenantId).find(
      (r) => r.id === existingId,
    );
    if (existing) return respond(key, existing, 200);
  }
  const today = tenantDate(tenantId, ctx.now);
  const pack = mockDb.statutoryReturnPacks.find(
    (p) =>
      p.id === data.packId &&
      p.effectiveFrom <= today &&
      (p.effectiveTo === null || p.effectiveTo >= today),
  );
  if (!pack) return fieldError("packId");
  const institution = ofTenant(mockDb.institutions, tenantId).find(
    (inst) => inst.id === data.institutionId,
  );
  if (!institution || !pack.institutionTypes.includes(institution.type)) {
    return fieldError("institutionId");
  }
  const hasOpen = ofTenant(mockDb.statutoryReturnRuns, tenantId).some(
    (r) =>
      r.packId === data.packId &&
      r.institutionId === data.institutionId &&
      r.periodLabel === data.periodLabel &&
      r.status !== "rejected",
  );
  if (hasOpen) throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const created = StatutoryReturnRunSchema.parse({
    id: `srr-${globalThis.crypto.randomUUID()}`,
    tenantId,
    institutionId: data.institutionId,
    packId: data.packId,
    periodLabel: data.periodLabel,
    status: "draft",
    preparedByStaffProfileId: staffProfileId,
    errorCount: 0,
    warningCount: 0,
    outputFileId: null,
    submittedByStaffProfileId: null,
    submittedAt: null,
    authorityReference: null,
    rejectionNote: null,
    createdAt: at,
    updatedAt: at,
  });
  mockDb.statutoryReturnRuns.push(created);
  clientIds().set(dedupeKey, created.id);
  return respond(key, created, 201);
}

function validateReturnRun(ctx: WriteContext, id: unknown): Response {
  const run = tenantRun(ctx.viewer.tenantId, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  if (!VALIDATABLE.has(run.status)) throw new ApiFailure("conflict");
  const openIssues = ofTenant(mockDb.statutoryReturnIssues, ctx.viewer.tenantId).filter(
    (issue) => issue.runId === run.id && issue.resolvedAt === null,
  );
  const errorCount = openIssues.filter((issue) => issue.severity === "error").length;
  const warningCount = openIssues.filter((issue) => issue.severity === "warning").length;
  const at = ctx.now.toISOString();
  const next = StatutoryReturnRunSchema.parse({
    ...run,
    status: errorCount > 0 ? "needs_fixes" : "ready",
    errorCount,
    warningCount,
    outputFileId: errorCount > 0 ? null : `srf-${globalThis.crypto.randomUUID()}`,
    updatedAt: at,
  });
  mockDb.statutoryReturnRuns[mockDb.statutoryReturnRuns.indexOf(run)] = next;
  return respond(key, next);
}

function submitReturnRun(ctx: WriteContext, id: unknown): Response {
  const staffProfileId = activeStaffProfileId(ctx.viewer, ctx.now);
  const run = tenantRun(ctx.viewer.tenantId, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = StatutoryReturnSubmitInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (run.status !== "ready") throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const next = StatutoryReturnRunSchema.parse({
    ...run,
    status: "submitted",
    submittedByStaffProfileId: staffProfileId,
    submittedAt: at,
    authorityReference: parsed.data.authorityReference,
    updatedAt: at,
  });
  mockDb.statutoryReturnRuns[mockDb.statutoryReturnRuns.indexOf(run)] = next;
  return respond(key, next);
}

function recordReturnOutcome(ctx: WriteContext, id: unknown): Response {
  const run = tenantRun(ctx.viewer.tenantId, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = StatutoryReturnOutcomeInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (run.status !== "submitted") throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const next = StatutoryReturnRunSchema.parse({
    ...run,
    status: parsed.data.outcome,
    rejectionNote: parsed.data.rejectionNote,
    updatedAt: at,
  });
  mockDb.statutoryReturnRuns[mockDb.statutoryReturnRuns.indexOf(run)] = next;
  return respond(key, next);
}

function setArchiveLegalHold(ctx: WriteContext, id: unknown): Response {
  const record = tenantArchiveRecord(ctx.viewer.tenantId, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = ArchiveLegalHoldInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (record.retentionState === "crypto_shredded" || record.legalHold === parsed.data.legalHold) {
    throw new ApiFailure("conflict");
  }
  const at = ctx.now.toISOString();
  const next = ArchiveRecordSchema.parse({
    ...record,
    legalHold: parsed.data.legalHold,
    legalHoldNote: parsed.data.note,
    updatedAt: at,
  });
  mockDb.archiveRecords[mockDb.archiveRecords.indexOf(record)] = next;
  return respond(key, next);
}

const post = (path: string, permission: string, fn: (ctx: WriteContext, id: unknown) => Response) =>
  http.post(`*${API_BASE}${path}`, ({ request, params }) =>
    writeM88(request, permission, (c) => fn(c, params["id"])),
  );

export const m88WriteHandlers = [
  post("/statutory-return-runs", RETURN_MANAGE, (c) => startReturnRun(c)),
  post("/statutory-return-runs/:id/validate", RETURN_MANAGE, validateReturnRun),
  post("/statutory-return-runs/:id/submit", RETURN_MANAGE, submitReturnRun),
  post("/statutory-return-runs/:id/outcome", RETURN_MANAGE, recordReturnOutcome),
  post("/archive-records/:id/legal-hold", ARCHIVE_MANAGE, setArchiveLegalHold),
];
