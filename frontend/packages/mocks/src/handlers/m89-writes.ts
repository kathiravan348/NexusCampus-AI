import {
  PracticalLogEntryInputSchema,
  PracticalLogEntrySchema,
  PracticalProgressSchema,
  PracticalRejectInputSchema,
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

/** M89 writes (NEX-426, D140, D154): record practical log entry (L2), sign off (L2), reject (L1). */

const RECORD = "m89.signoff.record";
const MANAGE = "m89.lab.manage";
const ALLOWED = [RECORD, MANAGE] as const;
const INVALID = "Invalid practical sign-off field";
const MS_PER_HOUR = 60 * 60 * 1000;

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
  let map = replayCache.get(mockDb.practicalLogEntries);
  if (!map) replayCache.set(mockDb.practicalLogEntries, (map = new Map()));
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

function activeStaff(tenantId: string, now: Date) {
  const today = tenantDate(tenantId, now);
  return ofTenant(mockDb.roleProfiles, tenantId).filter(
    (p) =>
      p.kind === "staff" &&
      p.status === "active" &&
      p.effectiveFrom <= today &&
      (p.effectiveTo === null || p.effectiveTo >= today),
  );
}

function splitInstant(value: string): [string, string] {
  const [base = "", fraction = ""] = value.slice(0, -1).split(".", 2);
  return [base.padEnd(19, ":00"), fraction];
}

function isAfterInstant(left: string, right: string): boolean {
  const [leftBase, leftFraction] = splitInstant(left);
  const [rightBase, rightFraction] = splitInstant(right);
  if (leftBase !== rightBase) return leftBase > rightBase;
  const precision = Math.max(leftFraction.length, rightFraction.length);
  return leftFraction.padEnd(precision, "0") > rightFraction.padEnd(precision, "0");
}

function recomputeProgress(tenantId: string, competencyId: string, learnerId: string): void {
  const comp = ofTenant(mockDb.practicalCompetencies, tenantId).find((c) => c.id === competencyId);
  if (!comp) return;
  const signed = ofTenant(mockDb.practicalLogEntries, tenantId).filter(
    (e) =>
      e.competencyId === competencyId && e.learnerId === learnerId && e.status === "signed_off",
  );
  const signedOffCount = signed.length;
  const rawHours = signed.reduce(
    (sum, e) => sum + (Date.parse(e.endedAt) - Date.parse(e.startedAt)) / MS_PER_HOUR,
    0,
  );
  const signedOffHours = Math.round(rawHours * 10) / 10;
  const complete =
    signedOffCount >= comp.requiredSignoffs &&
    (comp.requiredHours === null || signedOffHours >= comp.requiredHours);
  const row = PracticalProgressSchema.parse({
    competencyId,
    learnerId,
    requiredSignoffs: comp.requiredSignoffs,
    requiredHours: comp.requiredHours,
    signedOffCount,
    signedOffHours,
    complete,
  });
  const idx = mockDb.practicalProgress.findIndex(
    (p) => p.competencyId === competencyId && p.learnerId === learnerId,
  );
  if (idx >= 0) mockDb.practicalProgress[idx] = row;
  else mockDb.practicalProgress.push(row);
}

async function writeM89(
  request: Request,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M89")) throw new ApiFailure("module_disabled");
    if (!ALLOWED.some((perm) => viewer.permissions.has(perm))) throw new ApiFailure("forbidden");
    const now = new Date();
    const staffProfileId = activeStaff(viewer.tenantId, now).find(
      (p) => p.personId === viewer.personId,
    )?.id;
    if (!staffProfileId) throw new ApiFailure("forbidden");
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

function recordEntry(ctx: WriteContext): Response {
  const { tenantId } = ctx.viewer;
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = PracticalLogEntryInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const data = parsed.data;
  const existing = ofTenant(mockDb.practicalLogEntries, tenantId).find(
    (e) => e.clientId === data.clientId,
  );
  if (existing) {
    if (
      existing.supervisorStaffProfileId !== ctx.staffProfileId &&
      !ctx.viewer.permissions.has(MANAGE)
    ) {
      throw new ApiFailure("conflict");
    }
    return respond(key, existing, 200);
  }
  if (!ofTenant(mockDb.practicalCompetencies, tenantId).some((c) => c.id === data.competencyId)) {
    return fieldError("competencyId");
  }
  if (!ofTenant(mockDb.learners, tenantId).some((l) => l.id === data.learnerId)) {
    return fieldError("learnerId");
  }
  if (
    data.assetId !== null &&
    !ofTenant(mockDb.assets, tenantId).some((a) => a.id === data.assetId)
  ) {
    return fieldError("assetId");
  }
  const at = ctx.now.toISOString();
  if (isAfterInstant(data.endedAt, at)) return fieldError("endedAt");
  const entry = PracticalLogEntrySchema.parse({
    id: `plg-${globalThis.crypto.randomUUID()}`,
    clientId: data.clientId,
    tenantId,
    competencyId: data.competencyId,
    learnerId: data.learnerId,
    startedAt: data.startedAt,
    endedAt: data.endedAt,
    assetId: data.assetId,
    supervisorStaffProfileId: ctx.staffProfileId,
    note: data.note,
    evidenceFileIds: data.evidenceFileIds,
    status: "submitted",
    decidedAt: null,
    rejectionNote: null,
    createdAt: at,
    updatedAt: at,
  });
  mockDb.practicalLogEntries.push(entry);
  return respond(key, entry, 201);
}

function scopedEntry(ctx: WriteContext, id: unknown) {
  const entry = found(
    ofTenant(mockDb.practicalLogEntries, ctx.viewer.tenantId).find((e) => e.id === id),
  );
  if (
    !ctx.viewer.permissions.has(MANAGE) &&
    entry.supervisorStaffProfileId !== ctx.staffProfileId
  ) {
    throw new ApiFailure("not_found");
  }
  return entry;
}

function signOffEntry(ctx: WriteContext, id: unknown): Response {
  const entry = scopedEntry(ctx, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  if (entry.status === "signed_off") return respond(key, entry, 200);
  if (entry.status !== "submitted") throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const next = PracticalLogEntrySchema.parse({
    ...entry,
    status: "signed_off",
    decidedAt: at,
    updatedAt: at,
  });
  mockDb.practicalLogEntries[mockDb.practicalLogEntries.indexOf(entry)] = next;
  recomputeProgress(ctx.viewer.tenantId, next.competencyId, next.learnerId);
  return respond(key, next, 200);
}

function rejectEntry(ctx: WriteContext, id: unknown): Response {
  const entry = scopedEntry(ctx, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = PracticalRejectInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (entry.status !== "submitted") throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const next = PracticalLogEntrySchema.parse({
    ...entry,
    status: "rejected",
    decidedAt: at,
    rejectionNote: parsed.data.note,
    updatedAt: at,
  });
  mockDb.practicalLogEntries[mockDb.practicalLogEntries.indexOf(entry)] = next;
  return respond(key, next, 200);
}

const post = (path: string, fn: (ctx: WriteContext, id: unknown) => Response) =>
  http.post(`*${API_BASE}${path}`, ({ request, params }) =>
    writeM89(request, (c) => fn(c, params["id"])),
  );

export const m89WriteHandlers = [
  post("/practical-log-entries", (c) => recordEntry(c)),
  post("/practical-log-entries/:id/sign-off", (c, id) => signOffEntry(c, id)),
  post("/practical-log-entries/:id/reject", (c, id) => rejectEntry(c, id)),
];
