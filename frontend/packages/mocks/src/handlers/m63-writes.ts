import {
  ServiceAiDecisionInputSchema,
  ServiceAssignInputSchema,
  ServiceCommentInputSchema,
  ServiceDeskAiSuggestionSchema,
  ServiceRequestEventSchema,
  ServiceRequestInputSchema,
  ServiceRequestSchema,
  ServiceStatusInputSchema,
  type ServiceRequest,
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

/** M63 writes (NEX-427, D140, D157): raise request, comment, assign, status, AI decision. */

const CREATE = "m63.ticket.create";
const MANAGE = "m63.ticket.manage";
const INVALID = "Invalid service desk field";

type Status = ServiceRequest["status"];
type ReplayEntry = { readonly status: number; readonly body: JsonBodyType };

interface WriteContext {
  readonly viewer: Viewer;
  readonly now: Date;
  readonly raw: unknown;
  readonly key: () => string;
}

const TRANSITIONS: Readonly<Record<Status, readonly Status[]>> = {
  open: ["in_progress", "waiting", "resolved", "withdrawn"],
  in_progress: ["waiting", "resolved"],
  waiting: ["in_progress", "resolved", "withdrawn"],
  resolved: ["closed", "in_progress"],
  closed: [],
  withdrawn: [],
};

/** Idempotency & clientId maps keyed per mockDb table so `resetMockDb()` clears them too. */
const replayCache = new WeakMap<object, Map<string, ReplayEntry>>();
const clientIdCache = new WeakMap<object, Map<string, string>>();

function replays(): Map<string, ReplayEntry> {
  let map = replayCache.get(mockDb.serviceRequests);
  if (!map) replayCache.set(mockDb.serviceRequests, (map = new Map()));
  return map;
}

function clientIds(): Map<string, string> {
  let map = clientIdCache.get(mockDb.serviceRequests);
  if (!map) clientIdCache.set(mockDb.serviceRequests, (map = new Map()));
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

const canManage = (viewer: Viewer): boolean => viewer.permissions.has(MANAGE);

/** Same visibility rule as `m63.ts` (D157): named-person hiding beats manage; non-managers see own non-anonymous only. */
function visibleRequests(viewer: Viewer): ServiceRequest[] {
  const manage = canManage(viewer);
  return ofTenant(mockDb.serviceRequests, viewer.tenantId).filter((row) => {
    if (row.kind === "grievance" && row.namedPersonIds.includes(viewer.personId)) {
      return false;
    }
    if (manage) return true;
    return !row.anonymous && row.raisedByPersonId === viewer.personId;
  });
}

function visibleRequest(viewer: Viewer, id: unknown): ServiceRequest {
  return found(visibleRequests(viewer).find((row) => row.id === id));
}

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

function nextReference(tenantId: string): string {
  let max = 0;
  for (const row of ofTenant(mockDb.serviceRequests, tenantId)) {
    const match = /^SR-(\d+)$/.exec(row.reference);
    if (match?.[1]) max = Math.max(max, Number(match[1]));
  }
  return `SR-${String(max + 1).padStart(4, "0")}`;
}

async function writeM63(
  request: Request,
  allowed: readonly string[],
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M63")) throw new ApiFailure("module_disabled");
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

function raiseRequest(ctx: WriteContext): Response {
  const { tenantId, userId, personId } = ctx.viewer;
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = ServiceRequestInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const data = parsed.data;
  const dedupeKey = JSON.stringify([tenantId, userId, data.clientId]);
  const existingId = clientIds().get(dedupeKey);
  if (existingId) {
    const existing = ofTenant(mockDb.serviceRequests, tenantId).find((r) => r.id === existingId);
    if (existing) return respond(key, existing, 200);
  }
  const catItem =
    data.catalogueItemId === null
      ? null
      : ofTenant(mockDb.serviceCatalogueItems, tenantId).find(
          (item) => item.id === data.catalogueItemId && item.active,
        );
  if (data.catalogueItemId !== null && !catItem) return fieldError("catalogueItemId");
  const tenantPeople = new Set(ofTenant(mockDb.people, tenantId).map((p) => p.id));
  if (data.namedPersonIds.some((pid) => !tenantPeople.has(pid))) {
    return fieldError("namedPersonIds");
  }
  const at = ctx.now.toISOString();
  const slaHours = catItem ? catItem.slaResolveHours : 72;
  const created = ServiceRequestSchema.parse({
    id: `srq-${globalThis.crypto.randomUUID()}`,
    tenantId,
    reference: nextReference(tenantId),
    kind: data.kind,
    catalogueItemId: data.catalogueItemId,
    raisedByPersonId: data.anonymous ? null : personId,
    anonymous: data.anonymous,
    subject: data.subject,
    body: data.body,
    namedPersonIds: [...data.namedPersonIds],
    assignedToStaffProfileId: null,
    priority: "normal",
    status: "open",
    firstRespondedAt: null,
    resolvedAt: null,
    dueBy: new Date(ctx.now.getTime() + slaHours * 3_600_000).toISOString(),
    slaBreached: false,
    attachmentFileIds: [...data.attachmentFileIds],
    createdAt: at,
    updatedAt: at,
  });
  mockDb.serviceRequests.push(created);
  clientIds().set(dedupeKey, created.id);
  return respond(key, created, 201);
}

function addComment(ctx: WriteContext, id: unknown): Response {
  const req = visibleRequest(ctx.viewer, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = ServiceCommentInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const manage = canManage(ctx.viewer);
  if (!manage && parsed.data.visibility !== "requester") return fieldError("visibility");
  if (req.status === "closed" || req.status === "withdrawn") throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const event = ServiceRequestEventSchema.parse({
    id: `sre-${globalThis.crypto.randomUUID()}`,
    tenantId: ctx.viewer.tenantId,
    serviceRequestId: req.id,
    kind: "comment",
    visibility: parsed.data.visibility,
    text: parsed.data.text,
    fromStatus: null,
    toStatus: null,
    actorPersonId: ctx.viewer.personId,
    createdAt: at,
  });
  mockDb.serviceRequestEvents.push(event);
  if (manage && req.status === "open" && req.firstRespondedAt === null) {
    mockDb.serviceRequests[mockDb.serviceRequests.indexOf(req)] = ServiceRequestSchema.parse({
      ...req,
      firstRespondedAt: at,
      updatedAt: at,
    });
  }
  return respond(key, event, 201);
}

function assignRequest(ctx: WriteContext, id: unknown): Response {
  const req = visibleRequest(ctx.viewer, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = ServiceAssignInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (req.status === "closed" || req.status === "withdrawn") throw new ApiFailure("conflict");
  const profile = activeStaff(ctx.viewer.tenantId, ctx.now).find(
    (p) => p.id === parsed.data.staffProfileId,
  );
  if (
    !profile ||
    req.namedPersonIds.includes(profile.personId) ||
    req.namedPersonIds.includes(profile.id)
  ) {
    return fieldError("staffProfileId");
  }
  const at = ctx.now.toISOString();
  const next = ServiceRequestSchema.parse({
    ...req,
    assignedToStaffProfileId: profile.id,
    updatedAt: at,
  });
  mockDb.serviceRequests[mockDb.serviceRequests.indexOf(req)] = next;
  mockDb.serviceRequestEvents.push(
    ServiceRequestEventSchema.parse({
      id: `sre-${globalThis.crypto.randomUUID()}`,
      tenantId: ctx.viewer.tenantId,
      serviceRequestId: req.id,
      kind: "assignment",
      visibility: "internal",
      text: null,
      fromStatus: null,
      toStatus: null,
      actorPersonId: ctx.viewer.personId,
      createdAt: at,
    }),
  );
  return respond(key, next);
}

function setStatus(ctx: WriteContext, id: unknown): Response {
  const req = visibleRequest(ctx.viewer, id);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = ServiceStatusInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const { toStatus, note } = parsed.data;
  if (!canManage(ctx.viewer) && toStatus !== "withdrawn") throw new ApiFailure("forbidden");
  if (!TRANSITIONS[req.status].includes(toStatus)) throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const resolvedAt =
    toStatus === "resolved" || toStatus === "closed" ? (req.resolvedAt ?? at) : null;
  const next = ServiceRequestSchema.parse({ ...req, status: toStatus, resolvedAt, updatedAt: at });
  mockDb.serviceRequests[mockDb.serviceRequests.indexOf(req)] = next;
  mockDb.serviceRequestEvents.push(
    ServiceRequestEventSchema.parse({
      id: `sre-${globalThis.crypto.randomUUID()}`,
      tenantId: ctx.viewer.tenantId,
      serviceRequestId: req.id,
      kind: "status_change",
      visibility: "requester",
      text: note,
      fromStatus: req.status,
      toStatus,
      actorPersonId: ctx.viewer.personId,
      createdAt: at,
    }),
  );
  return respond(key, next);
}

function decideAiSuggestion(ctx: WriteContext, id: unknown): Response {
  const { tenantId, personId } = ctx.viewer;
  const staffProfileId = activeStaff(tenantId, ctx.now).find((p) => p.personId === personId)?.id;
  if (!staffProfileId) throw new ApiFailure("forbidden");
  const suggestion = found(
    ofTenant(mockDb.serviceDeskAiSuggestions, tenantId).find((row) => row.id === id),
  );
  const req = visibleRequests(ctx.viewer).find((r) => r.id === suggestion.serviceRequestId);
  if (!req || req.kind === "grievance") throw new ApiFailure("not_found");
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = ServiceAiDecisionInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (suggestion.decision !== "pending") throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const draftText =
    suggestion.kind === "answer_draft" && parsed.data.editedText !== null
      ? parsed.data.editedText
      : suggestion.draftText;
  const next = ServiceDeskAiSuggestionSchema.parse({
    ...suggestion,
    decision: parsed.data.decision,
    draftText,
    decidedByStaffProfileId: staffProfileId,
    decidedAt: at,
  });
  mockDb.serviceDeskAiSuggestions[mockDb.serviceDeskAiSuggestions.indexOf(suggestion)] = next;
  return respond(key, next);
}

const post = (
  path: string,
  allowed: readonly string[],
  fn: (ctx: WriteContext, id: unknown) => Response,
) =>
  http.post(`*${API_BASE}${path}`, ({ request, params }) =>
    writeM63(request, allowed, (c) => fn(c, params["id"])),
  );

export const m63WriteHandlers = [
  post("/service-requests", [CREATE, MANAGE], (c) => raiseRequest(c)),
  post("/service-requests/:id/comments", [CREATE, MANAGE], addComment),
  post("/service-requests/:id/assign", [MANAGE], assignRequest),
  post("/service-requests/:id/status", [CREATE, MANAGE], setStatus),
  post("/service-desk-ai-suggestions/:id/decision", [MANAGE], decideAiSuggestion),
];
