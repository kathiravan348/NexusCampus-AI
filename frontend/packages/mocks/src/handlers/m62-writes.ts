import {
  BehaviourPointInputSchema,
  BehaviourPointSchema,
  BehaviourIncidentInputSchema,
  BehaviourIncidentSchema,
  CounsellingSessionInputSchema,
  CounsellingSessionUpdateInputSchema,
  CounsellingSessionSchema,
} from "@nexus/contracts";
import type { ZodType } from "zod";
import { ApiFailure, apiError, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { learnersWithin } from "./m61Places";
import { found, type RouteContext } from "./route";
import { appendAudit, json, writeRoute } from "./write";

export const RECORD = "m62.behaviour.record";
export const COUNSELLING = "m62.counselling.manage";
export const SAFEGUARDING = "m62.safeguarding.manage";

export interface WellbeingWriteContext {
  readonly viewer: Viewer;
  readonly tenantId: string;
  readonly staffProfileId: string;
  readonly now: Date;
  readonly raw: unknown;
}

interface WriteResult {
  readonly status: 200 | 201;
  readonly row: { readonly id?: string; readonly tenantId: string };
  readonly targetType: string;
  readonly fields: readonly string[];
  readonly apply: () => void;
}

interface ReplayState {
  readonly rows: Map<string, WriteResult["row"]>;
  readonly pending: Map<string, Promise<unknown>>;
}

// A fresh mock database also starts with an empty replay cache.
const replayStates = new WeakMap<object, ReplayState>();

export function invalidWellbeingInput(...paths: string[]) {
  return apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid field" })),
  );
}

export function wellbeingInput<T>(schema: ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw invalidWellbeingInput(...parsed.error.issues.map(({ path }) => path.join(".") || "body"));
  }
  return parsed.data;
}

export function ownWellbeingRow<T extends { readonly id: string; readonly tenantId: string }>(
  rows: readonly T[],
  ctx: WellbeingWriteContext,
  id: unknown,
): T | undefined {
  return rows.find((row) => row.tenantId === ctx.tenantId && row.id === id);
}

/** 404 for a learner outside the places of `right`, as for an unknown one (NEX-881). */
export function checkLearnerAt(ctx: WellbeingWriteContext, right: string, id: string): void {
  if (!learnersWithin(ctx.viewer, right).has(id)) throw new ApiFailure("not_found");
}

/** A record of a learner at a place of `right`. */
export function reachableRow<T extends { id: string; tenantId: string; learnerId: string }>(
  rows: readonly T[],
  ctx: WellbeingWriteContext,
  right: string,
  id: unknown,
): T {
  const row = found(ownWellbeingRow(rows, ctx, id));
  checkLearnerAt(ctx, right, row.learnerId);
  return row;
}

export const wellbeingId = (prefix: string) => `${prefix}-${globalThis.crypto.randomUUID()}`;

export function writeM62(
  method: "post" | "patch" | "put",
  path: string,
  permissions: readonly (typeof RECORD | typeof COUNSELLING | typeof SAFEGUARDING)[],
  idempotency: "required" | "optional" | "clientId",
  action: (ctx: WellbeingWriteContext, id: string | undefined) => WriteResult | Response,
) {
  return writeRoute(method, path, { module: "M62", permission: null }, async (route) => {
    try {
      return await resolveWrite(route);
    } catch (error) {
      if (error instanceof Response) return error;
      throw error;
    }
  });

  async function resolveWrite({ request, viewer, url, params }: RouteContext): Promise<Response> {
    const permission = permissions.find((candidate) => viewer.permissions.has(candidate));
    if (!permission) throw new ApiFailure("forbidden");

    const { tenantId, userId, personId } = viewer;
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
    if (idempotency === "required" && !key) throw invalidWellbeingInput("Idempotency-Key");
    const replayKey =
      idempotency !== "clientId" && key
        ? JSON.stringify([tenantId, userId, method, url.pathname, key])
        : null;
    const raw: unknown = await request.json().catch(() => undefined);

    const table = mockDb.behaviourPoints;
    let state = replayStates.get(table);
    if (!state) {
      state = { rows: new Map(), pending: new Map() };
      replayStates.set(table, state);
    }

    // Serialize M62 writes per tenant while the audit hash is calculated.
    const { rows, pending } = state;
    const write = (pending.get(tenantId) ?? Promise.resolve()).then(async () => {
      const cached = replayKey === null ? undefined : rows.get(replayKey);
      if (cached) return json(cached);

      const result = action(
        { viewer, tenantId, staffProfileId: staff.id, now: new Date(), raw },
        params["id"],
      );
      if (result instanceof Response) return result;
      await appendAudit(viewer, {
        module: "M62",
        action: permission,
        targetType: result.targetType,
        targetId: result.row.id ?? result.row.tenantId,
        fields: result.fields,
      });
      result.apply();
      if (replayKey !== null) rows.set(replayKey, result.row);
      return json(result.row, result.status);
    });
    const tail = write.catch(() => undefined);
    pending.set(tenantId, tail);
    try {
      return await write;
    } finally {
      if (pending.get(tenantId) === tail) pending.delete(tenantId);
    }
  }
}

function ownReplay<T extends { readonly tenantId: string; readonly clientId: string }>(
  rows: readonly T[],
  ctx: WellbeingWriteContext,
  clientId: string,
  actor: (row: T) => string,
): Response | undefined {
  const row = rows.find((item) => item.tenantId === ctx.tenantId && item.clientId === clientId);
  if (!row) return undefined;
  if (actor(row) !== ctx.staffProfileId) throw new ApiFailure("conflict");
  return json(row);
}

function award(ctx: WellbeingWriteContext): WriteResult | Response {
  const input = wellbeingInput(BehaviourPointInputSchema, ctx.raw);
  const replay = ownReplay(
    mockDb.behaviourPoints,
    ctx,
    input.clientId,
    (row) => row.awardedByStaffProfileId,
  );
  if (replay) return replay;
  checkLearnerAt(ctx, RECORD, input.learnerId);
  if (Date.parse(input.awardedAt) > ctx.now.getTime() + 300_000)
    throw invalidWellbeingInput("awardedAt");
  const row = wellbeingInput(BehaviourPointSchema, {
    ...input,
    id: wellbeingId("point"),
    tenantId: ctx.tenantId,
    awardedByStaffProfileId: ctx.staffProfileId,
  });
  return {
    status: 201,
    row,
    targetType: "behaviourPoint",
    fields: Object.keys(row),
    apply: () => mockDb.behaviourPoints.push(row),
  };
}

function incident(ctx: WellbeingWriteContext): WriteResult {
  const input = wellbeingInput(BehaviourIncidentInputSchema, ctx.raw);
  for (const id of input.learnerIds) checkLearnerAt(ctx, RECORD, id);
  const now = ctx.now.toISOString();
  const row = wellbeingInput(BehaviourIncidentSchema, {
    ...input,
    id: wellbeingId("incident"),
    tenantId: ctx.tenantId,
    reportedByStaffProfileId: ctx.staffProfileId,
    escalatedCaseId: null,
    createdAt: now,
    updatedAt: now,
  });
  return {
    status: 201,
    row,
    targetType: "behaviourIncident",
    fields: Object.keys(row),
    apply: () => mockDb.behaviourIncidents.push(row),
  };
}

function session(ctx: WellbeingWriteContext): WriteResult {
  const input = wellbeingInput(CounsellingSessionInputSchema, ctx.raw);
  checkLearnerAt(ctx, COUNSELLING, input.learnerId);
  const now = ctx.now.toISOString();
  const row = wellbeingInput(CounsellingSessionSchema, {
    ...input,
    id: wellbeingId("session"),
    tenantId: ctx.tenantId,
    counsellorStaffProfileId: ctx.staffProfileId,
    createdAt: now,
    updatedAt: now,
  });
  return {
    status: 201,
    row,
    targetType: "counsellingSession",
    fields: Object.keys(row),
    apply: () => mockDb.counsellingSessions.push(row),
  };
}

function updateSession(ctx: WellbeingWriteContext, id: string | undefined): WriteResult {
  const previous = reachableRow(mockDb.counsellingSessions, ctx, COUNSELLING, id);
  if (previous.counsellorStaffProfileId !== ctx.staffProfileId) throw new ApiFailure("forbidden");
  const input = wellbeingInput(CounsellingSessionUpdateInputSchema, ctx.raw);
  const row = wellbeingInput(CounsellingSessionSchema, {
    ...previous,
    ...input,
    updatedAt: ctx.now.toISOString(),
  });
  return {
    status: 200,
    row,
    targetType: "counsellingSession",
    fields: [...Object.keys(input), "updatedAt"],
    apply: () => {
      mockDb.counsellingSessions[mockDb.counsellingSessions.indexOf(previous)] = row;
    },
  };
}

export const m62WriteHandlers = [
  writeM62("post", "/behaviour-points", [RECORD], "clientId", award),
  writeM62("post", "/behaviour-incidents", [RECORD], "required", incident),
  writeM62("post", "/counselling-sessions", [COUNSELLING], "required", session),
  writeM62("patch", "/counselling-sessions/:id", [COUNSELLING], "required", updateSession),
];
