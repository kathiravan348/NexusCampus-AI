import {
  GovernanceAiSummaryDecisionInputSchema,
  GovernanceMeetingCancelInputSchema,
  GovernanceMeetingInputSchema,
  GovernanceMeetingSchema,
  GovernanceMinutesAiSummarySchema,
  GovernanceMinutesSchema,
  GovernanceResolutionInputSchema,
  GovernanceResolutionSchema,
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

/** M90 governance writes (NEX-430, D140, A-4, V-7): meetings, resolutions, minutes, AI summary. */

const GOV_MANAGE = "m90.governance.manage";
const INVALID = "Invalid governance field";

type ReplayEntry = { readonly status: number; readonly body: JsonBodyType };

interface WriteContext {
  readonly viewer: Viewer;
  readonly now: Date;
  readonly raw: unknown;
  readonly key: () => string;
}

/** Keyed on `mockDb.governanceMeetings` so `resetMockDb()` clears replay and clientId maps. */
const replayCache = new WeakMap<object, Map<string, ReplayEntry>>();
const clientIdCache = new WeakMap<object, Map<string, string>>();

function tableMap<V>(cache: WeakMap<object, Map<string, V>>): Map<string, V> {
  let map = cache.get(mockDb.governanceMeetings);
  if (!map) cache.set(mockDb.governanceMeetings, (map = new Map()));
  return map;
}

const replayHit = (key: string) => {
  const hit = tableMap(replayCache).get(key);
  return hit ? HttpResponse.json(hit.body, { status: hit.status }) : null;
};

const respond = (key: string, body: JsonBodyType, status = 200) => {
  tableMap(replayCache).set(key, { status, body });
  return HttpResponse.json(body, { status });
};

const fieldError = (path: string) => apiError(422, "invalid_request", [{ path, message: INVALID }]);
const invalidBody = (err: { issues: readonly { path: readonly PropertyKey[] }[] }) =>
  apiError(
    422,
    "invalid_request",
    err.issues.map((i) => ({ path: i.path.join(".") || "body", message: INVALID })),
  );

function tenantRow<T extends { id: string; tenantId: string }>(
  rows: readonly T[],
  tenantId: string,
  id: unknown,
): T {
  return found(ofTenant(rows, tenantId).find((row) => row.id === id));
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

async function writeGovernance(
  request: Request,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M90")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(GOV_MANAGE)) throw new ApiFailure("forbidden");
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

function scheduleMeeting(ctx: WriteContext): Response {
  const { tenantId, userId } = ctx.viewer;
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = GovernanceMeetingInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const { clientId, ...rest } = parsed.data;
  const dedupeKey = JSON.stringify(["meeting", tenantId, userId, clientId]);
  const existingId = tableMap(clientIdCache).get(dedupeKey);
  if (existingId) {
    const existing = ofTenant(mockDb.governanceMeetings, tenantId).find((m) => m.id === existingId);
    if (existing) return respond(key, existing, 200);
  }
  const body = tenantRow(mockDb.governanceBodies, tenantId, rest.bodyId);
  if (body.institutionId !== null) {
    const inst = tenantRow(mockDb.institutions, tenantId, body.institutionId);
    if (inst.status !== "active") throw new ApiFailure("conflict");
  }
  const staffIds = new Set(
    ofTenant(mockDb.roleProfiles, tenantId)
      .filter((p) => p.kind === "staff")
      .map((p) => p.id),
  );
  if (
    rest.agenda.some(
      (item) =>
        item.presenterStaffProfileId !== null && !staffIds.has(item.presenterStaffProfileId),
    )
  ) {
    throw new ApiFailure("not_found");
  }
  const at = ctx.now.toISOString();
  const created = GovernanceMeetingSchema.parse({
    id: `gvm-${globalThis.crypto.randomUUID()}`,
    tenantId,
    ...rest,
    bodyId: body.id,
    status: "scheduled",
    agenda: rest.agenda.map((item) => ({ ...item, paperFileIds: [...item.paperFileIds] })),
    packFileId: null,
    cancelReason: null,
    createdAt: at,
    updatedAt: at,
  });
  mockDb.governanceMeetings.push(created);
  tableMap(clientIdCache).set(dedupeKey, created.id);
  return respond(key, created, 201);
}

function holdMeeting(ctx: WriteContext, id: unknown): Response {
  const meeting = tenantRow(mockDb.governanceMeetings, ctx.viewer.tenantId, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  if (meeting.status !== "scheduled" || Date.parse(meeting.startsAt) > ctx.now.getTime()) {
    throw new ApiFailure("conflict");
  }
  const next = GovernanceMeetingSchema.parse({
    ...meeting,
    status: "held",
    updatedAt: ctx.now.toISOString(),
  });
  mockDb.governanceMeetings[mockDb.governanceMeetings.indexOf(meeting)] = next;
  return respond(key, next);
}

function cancelMeeting(ctx: WriteContext, id: unknown): Response {
  const meeting = tenantRow(mockDb.governanceMeetings, ctx.viewer.tenantId, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = GovernanceMeetingCancelInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (meeting.status !== "scheduled") throw new ApiFailure("conflict");
  const next = GovernanceMeetingSchema.parse({
    ...meeting,
    status: "cancelled",
    cancelReason: parsed.data.cancelReason,
    updatedAt: ctx.now.toISOString(),
  });
  mockDb.governanceMeetings[mockDb.governanceMeetings.indexOf(meeting)] = next;
  return respond(key, next);
}

function recordResolution(ctx: WriteContext): Response {
  const staffProfileId = activeStaffProfileId(ctx.viewer, ctx.now);
  const { tenantId, userId } = ctx.viewer;
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = GovernanceResolutionInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const { clientId, ...rest } = parsed.data;
  const dedupeKey = JSON.stringify(["resolution", tenantId, userId, clientId]);
  const existingId = tableMap(clientIdCache).get(dedupeKey);
  if (existingId) {
    const existing = ofTenant(mockDb.governanceResolutions, tenantId).find(
      (r) => r.id === existingId,
    );
    if (existing) return respond(key, existing, 200);
  }
  const meeting = tenantRow(mockDb.governanceMeetings, tenantId, rest.meetingId);
  if (meeting.status !== "held") throw new ApiFailure("conflict");
  if (!meeting.agenda.some((item) => item.order === rest.agendaOrder)) {
    return fieldError("agendaOrder");
  }
  if (ofTenant(mockDb.governanceResolutions, tenantId).some((r) => r.number === rest.number)) {
    throw new ApiFailure("conflict");
  }
  const at = ctx.now.toISOString();
  const created = GovernanceResolutionSchema.parse({
    id: `gvr-${globalThis.crypto.randomUUID()}`,
    tenantId,
    ...rest,
    meetingId: meeting.id,
    recordedByStaffProfileId: staffProfileId,
    createdAt: at,
    updatedAt: at,
  });
  mockDb.governanceResolutions.push(created);
  tableMap(clientIdCache).set(dedupeKey, created.id);
  return respond(key, created, 201);
}

function approveMinutes(ctx: WriteContext, id: unknown): Response {
  const staffProfileId = activeStaffProfileId(ctx.viewer, ctx.now);
  const minutes = tenantRow(mockDb.governanceMinutes, ctx.viewer.tenantId, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  if (minutes.status !== "draft") throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const next = GovernanceMinutesSchema.parse({
    ...minutes,
    status: "approved",
    approvedByStaffProfileId: staffProfileId,
    approvedAt: at,
    updatedAt: at,
  });
  mockDb.governanceMinutes[mockDb.governanceMinutes.indexOf(minutes)] = next;
  return respond(key, next);
}

function decideAiSummary(ctx: WriteContext, id: unknown): Response {
  const staffProfileId = activeStaffProfileId(ctx.viewer, ctx.now);
  const summary = tenantRow(mockDb.governanceMinutesAiSummaries, ctx.viewer.tenantId, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = GovernanceAiSummaryDecisionInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (summary.decision !== "pending") throw new ApiFailure("conflict");
  const next = GovernanceMinutesAiSummarySchema.parse({
    ...summary,
    decision: parsed.data.decision,
    summary: parsed.data.editedSummary ?? summary.summary,
    decidedByStaffProfileId: staffProfileId,
    decidedAt: ctx.now.toISOString(),
  });
  mockDb.governanceMinutesAiSummaries[mockDb.governanceMinutesAiSummaries.indexOf(summary)] = next;
  return respond(key, next);
}

const post = (path: string, fn: (ctx: WriteContext, id: unknown) => Response) =>
  http.post(`*${API_BASE}${path}`, ({ request, params }) =>
    writeGovernance(request, (c) => fn(c, params["id"])),
  );

export const m90WriteHandlers = [
  post("/governance-meetings", (c) => scheduleMeeting(c)),
  post("/governance-meetings/:id/hold", holdMeeting),
  post("/governance-meetings/:id/cancel", cancelMeeting),
  post("/governance-resolutions", (c) => recordResolution(c)),
  post("/governance-minutes/:id/approve", approveMinutes),
  post("/governance-minutes-ai-summaries/:id/decision", decideAiSummary),
];
