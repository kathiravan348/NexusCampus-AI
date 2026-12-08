import {
  CoverAssignmentSchema,
  CoverManualAssignInputSchema,
  CoverOverrideInputSchema,
  CoverProposalSchema,
  CoverRequestSchema,
  type CoverAssignment,
  type CoverRequest,
  type CoverRequestStatus,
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

/** M51 writes (NEX-375, D140, D153): proposal decisions, manual cover, notify, cancel, L2 done. */

const READ = "m51.cover.read";
const MANAGE = "m51.cover.manage";
const INVALID = "Invalid cover field";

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
  let map = replayCache.get(mockDb.coverAssignments);
  if (!map) replayCache.set(mockDb.coverAssignments, (map = new Map()));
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

const slotOccupied = (tenantId: string, reqId: string, slotId: string) =>
  ofTenant(mockDb.coverAssignments, tenantId).some(
    (a) =>
      a.coverRequestId === reqId &&
      a.timetableSlotId === slotId &&
      (a.status === "assigned" || a.status === "done"),
  );

const canCover = (tenantId: string, req: CoverRequest, staffId: string, now: Date) =>
  staffId !== req.absentStaffProfileId && activeStaff(tenantId, now).some((p) => p.id === staffId);

function recomputeRequestStatus(req: CoverRequest, at: string): void {
  const covered = new Set(
    ofTenant(mockDb.coverAssignments, req.tenantId)
      .filter(
        (a) => a.coverRequestId === req.id && (a.status === "assigned" || a.status === "done"),
      )
      .map((a) => a.timetableSlotId),
  );
  const count = req.periods.filter((p) => covered.has(p.timetableSlotId)).length;
  const status: CoverRequestStatus =
    count === 0 ? "open" : count === req.periods.length ? "covered" : "partly_covered";
  if (status !== req.status) {
    mockDb.coverRequests[mockDb.coverRequests.indexOf(req)] = CoverRequestSchema.parse({
      ...req,
      status,
      updatedAt: at,
    });
  }
}

function openRequest(tenantId: string, coverRequestId: string): CoverRequest {
  const req = found(ofTenant(mockDb.coverRequests, tenantId).find((r) => r.id === coverRequestId));
  if (req.status === "cancelled") throw new ApiFailure("conflict");
  return req;
}

function createAssignment(
  ctx: WriteContext,
  req: CoverRequest,
  slotId: string,
  coverStaffProfileId: string,
  coverProposalId: string | null,
  at: string,
): CoverAssignment {
  const row = CoverAssignmentSchema.parse({
    id: `cover-asg-${globalThis.crypto.randomUUID()}`,
    tenantId: ctx.viewer.tenantId,
    coverRequestId: req.id,
    timetableSlotId: slotId,
    coverStaffProfileId,
    assignedByStaffProfileId: ctx.staffProfileId,
    source: coverProposalId === null ? "manual" : "proposal",
    coverProposalId,
    status: "assigned",
    notifiedAt: null,
    createdAt: at,
    updatedAt: at,
  });
  mockDb.coverAssignments.push(row);
  recomputeRequestStatus(req, at);
  return row;
}

async function writeM51(
  request: Request,
  allowed: readonly string[],
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M51")) throw new ApiFailure("module_disabled");
    if (!allowed.some((perm) => viewer.permissions.has(perm))) throw new ApiFailure("forbidden");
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

function decideProposal(ctx: WriteContext, proposalId: unknown, override: boolean): Response {
  const { tenantId } = ctx.viewer;
  const proposal = found(
    ofTenant(mockDb.coverProposals, tenantId).find((p) => p.id === proposalId),
  );
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  let chosen: string | null = null;
  if (override) {
    const parsed = CoverOverrideInputSchema.safeParse(ctx.raw);
    if (!parsed.success) return invalidBody(parsed.error);
    chosen = parsed.data.chosenStaffProfileId;
  }
  const req = openRequest(tenantId, proposal.coverRequestId);
  if (proposal.decision !== "pending") throw new ApiFailure("conflict");
  const coverStaff = chosen ?? proposal.proposedStaffProfileId;
  if (!canCover(tenantId, req, coverStaff, ctx.now)) {
    if (override) return fieldError("chosenStaffProfileId");
    throw new ApiFailure("conflict");
  }
  const hasSlot = req.periods.some((p) => p.timetableSlotId === proposal.timetableSlotId);
  if (!hasSlot || slotOccupied(tenantId, req.id, proposal.timetableSlotId)) {
    throw new ApiFailure("conflict");
  }
  const at = ctx.now.toISOString();
  const next = CoverProposalSchema.parse({
    ...proposal,
    decision: override ? "overridden" : "accepted",
    chosenStaffProfileId: chosen,
    decidedByStaffProfileId: ctx.staffProfileId,
    decidedAt: at,
  });
  mockDb.coverProposals[mockDb.coverProposals.indexOf(proposal)] = next;
  createAssignment(
    ctx,
    req,
    proposal.timetableSlotId,
    coverStaff,
    override ? null : proposal.id,
    at,
  );
  return respond(key, next);
}

function manualAssign(ctx: WriteContext): Response {
  const { tenantId } = ctx.viewer;
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const parsed = CoverManualAssignInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const { coverRequestId, timetableSlotId, coverStaffProfileId } = parsed.data;
  const req = openRequest(tenantId, coverRequestId);
  if (!req.periods.some((p) => p.timetableSlotId === timetableSlotId)) {
    return fieldError("timetableSlotId");
  }
  if (!canCover(tenantId, req, coverStaffProfileId, ctx.now)) {
    return fieldError("coverStaffProfileId");
  }
  if (slotOccupied(tenantId, req.id, timetableSlotId)) throw new ApiFailure("conflict");
  const at = ctx.now.toISOString();
  const created = createAssignment(ctx, req, timetableSlotId, coverStaffProfileId, null, at);
  return respond(key, created, 201);
}

function mutateAssignment(
  ctx: WriteContext,
  id: unknown,
  action: "notify" | "cancel" | "done",
): Response {
  const { tenantId } = ctx.viewer;
  const row = found(ofTenant(mockDb.coverAssignments, tenantId).find((a) => a.id === id));
  if (action === "done" && row.coverStaffProfileId !== ctx.staffProfileId) {
    throw new ApiFailure(ctx.viewer.permissions.has(MANAGE) ? "forbidden" : "not_found");
  }
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  const req = openRequest(tenantId, row.coverRequestId);
  if (action === "done" && row.status === "done") return respond(key, row);
  if (row.status !== "assigned" || (action === "notify" && row.notifiedAt !== null)) {
    throw new ApiFailure("conflict");
  }
  const at = ctx.now.toISOString();
  const patch =
    action === "notify"
      ? { notifiedAt: at }
      : { status: action === "cancel" ? ("cancelled" as const) : ("done" as const) };
  const next = CoverAssignmentSchema.parse({ ...row, ...patch, updatedAt: at });
  mockDb.coverAssignments[mockDb.coverAssignments.indexOf(row)] = next;
  if (action !== "notify") recomputeRequestStatus(req, at);
  return respond(key, next);
}

const post = (
  path: string,
  allowed: readonly string[],
  fn: (ctx: WriteContext, id: unknown) => Response,
) =>
  http.post(`*${API_BASE}${path}`, ({ request, params }) =>
    writeM51(request, allowed, (c) => fn(c, params["id"])),
  );

export const m51WriteHandlers = [
  post("/cover-proposals/:id/accept", [MANAGE], (c, id) => decideProposal(c, id, false)),
  post("/cover-proposals/:id/override", [MANAGE], (c, id) => decideProposal(c, id, true)),
  post("/cover-assignments", [MANAGE], (c) => manualAssign(c)),
  post("/cover-assignments/:id/notify", [MANAGE], (c, id) => mutateAssignment(c, id, "notify")),
  post("/cover-assignments/:id/cancel", [MANAGE], (c, id) => mutateAssignment(c, id, "cancel")),
  post("/cover-assignments/:id/done", [READ, MANAGE], (c, id) => mutateAssignment(c, id, "done")),
];
