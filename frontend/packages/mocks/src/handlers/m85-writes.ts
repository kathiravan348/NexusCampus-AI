import {
  CrisisLogEntryInputSchema,
  CrisisLogEntrySchema,
  EmergencyAiDecisionInputSchema,
  EmergencyAiDraftSchema,
  EmergencyBroadcastInputSchema,
  EmergencyBroadcastSchema,
  EmergencyEventSchema,
  EmergencyFinishInputSchema,
  EmergencyStartInputSchema,
  type BroadcastAudience,
  type EmergencyFinishInput,
} from "@nexus/contracts";
import { HttpResponse, http, type JsonBodyType } from "msw";
import type { ZodType } from "zod";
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

const MANAGE = "m85.emergency.manage";
const SEND = "m85.broadcast.send";
export const MUSTER = "m85.muster.record";

export interface M85WriteContext {
  readonly tenantId: string;
  readonly staffProfileId: string;
  readonly now: Date;
  readonly raw: unknown;
}

interface WriteResult {
  readonly status: 200 | 201;
  readonly body: JsonBodyType;
}

// Resetting the mock database replaces the table and drops its replay cache.
const replayCache = new WeakMap<object, Map<string, WriteResult>>();
const eventReplays = new WeakMap<
  object,
  Map<string, { id: string; staff: string; device: string | null }>
>();

function eventReplay(ctx: M85WriteContext, body: EmergencyFinishInput, ending: boolean) {
  const table = mockDb.emergencyEvents;
  let cache = eventReplays.get(table);
  if (!cache) eventReplays.set(table, (cache = new Map()));
  const key = JSON.stringify([ctx.tenantId, ending, body.clientId]);
  const saved = cache.get(key);
  if (saved && (saved.staff !== ctx.staffProfileId || saved.device !== body.deviceId)) {
    throw new ApiFailure("conflict");
  }
  return {
    row: saved ? found(ownM85Row(table, ctx, saved.id)) : undefined,
    remember: (id: string) =>
      cache.set(key, { id, staff: ctx.staffProfileId, device: body.deviceId }),
  };
}

export function invalidM85Input(...paths: string[]) {
  return apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid field" })),
  );
}

export function m85Input<T>(schema: ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw invalidM85Input(...parsed.error.issues.map(({ path }) => path.join(".") || "body"));
  }
  return parsed.data;
}

type TenantRow = { readonly id: string; readonly tenantId: string };

export function ownM85Row<T extends TenantRow>(
  rows: readonly T[],
  ctx: M85WriteContext,
  id: unknown,
): T | undefined {
  return rows.find((row) => row.tenantId === ctx.tenantId && row.id === id);
}

export function postM85(
  path: string,
  permissions: readonly (typeof MANAGE | typeof SEND | typeof MUSTER)[],
  action: (ctx: M85WriteContext, id: unknown) => WriteResult,
) {
  const outbox = permissions.includes(MUSTER);
  const eventWrite = path.startsWith("/emergency-events");
  return http.post(`*${API_BASE}${path}`, async ({ request, params }) => {
    const early = await applyScenario(readScenario(request));
    if (early) return early;

    try {
      const viewer = readViewer(request);
      const { tenantId, userId, personId } = viewer;
      if (!entitled(tenantId, "M85")) throw new ApiFailure("module_disabled");
      if (!permissions.some((permission) => viewer.permissions.has(permission))) {
        throw new ApiFailure("forbidden");
      }

      const now = new Date();
      const today = tenantDate(tenantId, now);
      const staff = mockDb.roleProfiles.find(
        (row) =>
          row.tenantId === tenantId &&
          row.personId === personId &&
          row.kind === "staff" &&
          row.status === "active" &&
          row.effectiveFrom <= today &&
          (row.effectiveTo === null || row.effectiveTo >= today),
      );
      if (!staff) throw new ApiFailure("forbidden");

      const key = request.headers.get("Idempotency-Key")?.trim();
      if (!outbox && !key) {
        throw new ApiFailure("invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      }

      const raw: unknown = await request.json().catch(() => undefined);
      const ctx = { tenantId, staffProfileId: staff.id, now, raw };
      const result =
        outbox || eventWrite
          ? action(ctx, params["id"])
          : replay(JSON.stringify([tenantId, userId, new URL(request.url).pathname, key]), () =>
              action(ctx, params["id"]),
            );
      return HttpResponse.json(result.body, { status: result.status });
    } catch (error) {
      if (error instanceof ApiFailure) return failureResponse(error);
      if (error instanceof Response) return error;
      throw error;
    }
  });
}

function replay(key: string, action: () => WriteResult): WriteResult {
  const table = mockDb.emergencyEvents;
  let replays = replayCache.get(table);
  if (!replays) replayCache.set(table, (replays = new Map()));
  const cached = replays.get(key);
  if (cached) return cached;
  const result = action();
  replays.set(key, result);
  return result;
}

function startEmergency(ctx: M85WriteContext): WriteResult {
  const body = m85Input(EmergencyStartInputSchema, ctx.raw);
  const replay = eventReplay(ctx, body, false);
  if (replay.row) return { status: 200, body: replay.row };
  const { campusId, kind, mode, title } = body;
  if (body.campusId !== null && !ownM85Row(mockDb.campuses, ctx, body.campusId)) {
    throw invalidM85Input("campusId");
  }
  const overlaps = mockDb.emergencyEvents.some(
    (event) =>
      event.tenantId === ctx.tenantId &&
      event.status === "active" &&
      (event.campusId === null || body.campusId === null || event.campusId === body.campusId),
  );
  if (overlaps) throw new ApiFailure("conflict");

  const now = ctx.now.toISOString();
  const event = EmergencyEventSchema.parse({
    campusId,
    kind,
    mode,
    title,
    id: `emergency-event-${globalThis.crypto.randomUUID()}`,
    tenantId: ctx.tenantId,
    status: "active",
    startedAt: now,
    startedByStaffProfileId: ctx.staffProfileId,
    endedAt: null,
    createdAt: now,
    updatedAt: now,
  });
  mockDb.emergencyEvents.push(event);
  replay.remember(event.id);
  return { status: 201, body: event };
}

function finishEmergency(status: "ended" | "cancelled") {
  return (ctx: M85WriteContext, id: unknown): WriteResult => {
    const events = mockDb.emergencyEvents;
    const event = found(ownM85Row(events, ctx, id));
    const body = m85Input(EmergencyFinishInputSchema, ctx.raw);
    const replay = eventReplay(ctx, body, true);
    if (replay.row) return { status: 200, body: replay.row };
    if (event.status !== "active" || ctx.now.getTime() < Date.parse(event.startedAt)) {
      throw new ApiFailure("conflict");
    }
    const now = ctx.now.toISOString();
    const updated = EmergencyEventSchema.parse({ ...event, status, endedAt: now, updatedAt: now });
    events[events.indexOf(event)] = updated;
    replay.remember(updated.id);
    return { status: 200, body: updated };
  };
}

const profileAudiences: Readonly<Partial<Record<string, BroadcastAudience>>> = {
  staff: "staff",
  learner: "learners",
  guardian: "guardians",
};

function queuedCount(ctx: M85WriteContext, audiences: readonly BroadcastAudience[]): number {
  const people = new Set<string>();
  for (const profile of mockDb.roleProfiles) {
    const audience = profileAudiences[profile.kind];
    if (profile.tenantId === ctx.tenantId && audience && audiences.includes(audience)) {
      people.add(profile.personId);
    }
  }
  const visitors = audiences.includes("visitors")
    ? mockDb.visitorPasses.filter((pass) => pass.tenantId === ctx.tenantId).length
    : 0;
  return people.size + visitors;
}

function sendBroadcast(ctx: M85WriteContext): WriteResult {
  const body = m85Input(EmergencyBroadcastInputSchema, ctx.raw);
  const event = found(ownM85Row(mockDb.emergencyEvents, ctx, body.eventId));
  if (event.status !== "active") throw new ApiFailure("conflict");
  if (body.aiDraftId !== null) {
    const draft = ownM85Row(mockDb.emergencyAiDrafts, ctx, body.aiDraftId);
    if (
      draft?.kind !== "broadcast_message" ||
      draft.eventId !== event.id ||
      (draft.decision !== "accepted" && draft.decision !== "edited") ||
      draft.text !== body.message
    ) {
      throw invalidM85Input("aiDraftId");
    }
  }

  const broadcast = EmergencyBroadcastSchema.parse({
    ...body,
    id: `emergency-broadcast-${globalThis.crypto.randomUUID()}`,
    tenantId: ctx.tenantId,
    sentAt: ctx.now.toISOString(),
    sentByStaffProfileId: ctx.staffProfileId,
    queued: queuedCount(ctx, body.audiences),
    delivered: 0,
    failed: 0,
  });
  mockDb.emergencyBroadcasts.push(broadcast);
  return { status: 201, body: broadcast };
}

function addCrisisLogEntry(ctx: M85WriteContext): WriteResult {
  const body = m85Input(CrisisLogEntryInputSchema, ctx.raw);
  const event = found(ownM85Row(mockDb.emergencyEvents, ctx, body.eventId));
  if (event.status === "cancelled") throw new ApiFailure("conflict");

  const entry = CrisisLogEntrySchema.parse({
    ...body,
    id: `crisis-log-${globalThis.crypto.randomUUID()}`,
    tenantId: ctx.tenantId,
    authorStaffProfileId: ctx.staffProfileId,
    at: ctx.now.toISOString(),
  });
  mockDb.crisisLogEntries.push(entry);
  return { status: 201, body: entry };
}

function decideDraft(ctx: M85WriteContext, id: unknown): WriteResult {
  const rows = mockDb.emergencyAiDrafts;
  const draft = found(ownM85Row(rows, ctx, id));
  if (draft.decision !== "pending" || ctx.now.getTime() < Date.parse(draft.createdAt)) {
    throw new ApiFailure("conflict");
  }
  const body = m85Input(EmergencyAiDecisionInputSchema, ctx.raw);
  const decided = EmergencyAiDraftSchema.parse({
    ...draft,
    decision: body.decision,
    text: body.decision === "edited" ? body.text : draft.text,
    decidedByStaffProfileId: ctx.staffProfileId,
    decidedAt: ctx.now.toISOString(),
  });
  rows[rows.indexOf(draft)] = decided;
  return { status: 200, body: decided };
}

export const m85WriteHandlers = [
  postM85("/emergency-events", [MANAGE], startEmergency),
  postM85("/emergency-events/:id/end", [MANAGE], finishEmergency("ended")),
  postM85("/emergency-events/:id/cancel", [MANAGE], finishEmergency("cancelled")),
  postM85("/emergency-broadcasts", [SEND], sendBroadcast),
  postM85("/crisis-log", [MANAGE], addCrisisLogEntry),
  postM85("/emergency-ai-drafts/:id/decide", [MANAGE, SEND], decideDraft),
];
