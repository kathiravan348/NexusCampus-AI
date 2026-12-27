import {
  GateLogEntryInputSchema,
  GateLogEntrySchema,
  GateRestrictionCreateInputSchema,
  GateRestrictionEndInputSchema,
  GateRestrictionSchema,
  VisitorCheckInInputSchema,
  VisitorDenyInputSchema,
  VisitorPassCreateInputSchema,
  VisitorPassSchema,
  type VisitorPass,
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

export const MANAGE = "m60.visitor.manage";
const RECORD = "m60.gate.record";
const FIVE_MINUTES_MS = 5 * 60_000;

export interface WriteContext {
  readonly tenantId: string;
  readonly staffProfileId: string;
  readonly now: Date;
  readonly raw: unknown;
}

export interface WriteResult {
  readonly status: 200 | 201;
  readonly body: JsonBodyType;
}

/** A reset replaces the table and drops its replay cache. */
const replayCache = new WeakMap<object, Map<string, WriteResult>>();

const respond = ({ status, body }: WriteResult) => HttpResponse.json(body, { status });
export const invalid = (paths: string[]) =>
  apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid field" })),
  );

export function input<T>(schema: ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw invalid(result.error.issues.map(({ path }) => path.join(".") || "body"));
  }
  return result.data;
}

type TenantRow = { readonly id: string; readonly tenantId: string };

export function own<T extends TenantRow>(
  rows: readonly T[],
  ctx: Pick<WriteContext, "tenantId">,
  id: unknown,
) {
  return rows.find((row) => row.tenantId === ctx.tenantId && row.id === id);
}

export function post(
  path: string,
  permission: typeof MANAGE | typeof RECORD,
  action: (ctx: WriteContext, id: unknown, childId: unknown) => WriteResult | Promise<WriteResult>,
) {
  return http.post(`*${API_BASE}${path}`, async ({ request, params }) => {
    const early = await applyScenario(readScenario(request));
    if (early) return early;

    try {
      const viewer = readViewer(request);
      const { tenantId, userId, personId } = viewer;
      if (!entitled(tenantId, "M60")) throw new ApiFailure("module_disabled");
      if (!viewer.permissions.has(permission)) throw new ApiFailure("forbidden");
      const raw: unknown = await request.json().catch(() => undefined);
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

      const ctx = { tenantId, staffProfileId: staff.id, now, raw };
      if (permission === RECORD) return respond(await action(ctx, params["id"], params["fileId"]));

      const key = request.headers.get("Idempotency-Key")?.trim();
      if (!key) {
        throw new ApiFailure("invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      }
      const table = mockDb.visitorPasses;
      let replays = replayCache.get(table);
      if (!replays) replayCache.set(table, (replays = new Map()));
      const scope = JSON.stringify([tenantId, userId, new URL(request.url).pathname, key]);
      const cached = replays.get(scope);
      if (cached) return respond(cached);
      const result = await action(ctx, params["id"], params["fileId"]);
      replays.set(scope, result);
      return respond(result);
    } catch (error) {
      if (error instanceof ApiFailure) return failureResponse(error);
      if (error instanceof Response) return error;
      throw error;
    }
  });
}

function createPass(ctx: WriteContext): WriteResult {
  const body = input(VisitorPassCreateInputSchema, ctx.raw);
  if (!own(mockDb.campuses, ctx, body.campusId)) throw invalid(["campusId"]);
  if (
    body.hostStaffProfileId !== null &&
    own(mockDb.roleProfiles, ctx, body.hostStaffProfileId)?.kind !== "staff"
  )
    throw invalid(["hostStaffProfileId"]);

  const now = ctx.now.toISOString();
  const pass = VisitorPassSchema.parse({
    ...body,
    id: `visitor-pass-${globalThis.crypto.randomUUID()}`,
    tenantId: ctx.tenantId,
    status: "pre_registered",
    idDocumentKind: null,
    idDocumentLast4: null,
    photoFileId: null,
    badgeNumber: null,
    checkedInAt: null,
    checkedOutAt: null,
    deniedReason: null,
    deniedAt: null,
    createdByStaffProfileId: ctx.staffProfileId,
    createdAt: now,
    updatedAt: now,
  });
  mockDb.visitorPasses.push(pass);
  return { status: 201, body: pass };
}

function passTransition(
  from: VisitorPass["status"],
  status: VisitorPass["status"],
  patch: (ctx: WriteContext) => Partial<VisitorPass> = () => ({}),
) {
  return (ctx: WriteContext, id: unknown): WriteResult => {
    const row = found(own(mockDb.visitorPasses, ctx, id));
    if (row.status !== from) throw new ApiFailure("conflict");
    const updatedAt = ctx.now.toISOString();
    if (
      ctx.now.getTime() <
      Math.max(Date.parse(row.updatedAt), Date.parse(row.checkedInAt ?? row.createdAt))
    ) {
      throw new ApiFailure("conflict");
    }
    const next = VisitorPassSchema.parse({ ...row, ...patch(ctx), status, updatedAt });
    mockDb.visitorPasses[mockDb.visitorPasses.indexOf(row)] = next;
    return { status: 200, body: next };
  };
}

function recordGateEntry(ctx: WriteContext): WriteResult {
  const body = input(GateLogEntryInputSchema, ctx.raw);
  const entries = mockDb.gateLogEntries;
  const saved = entries.find(
    (row) => row.tenantId === ctx.tenantId && row.clientId === body.clientId,
  );
  if (saved) {
    if (saved.recordedByStaffProfileId !== ctx.staffProfileId) throw new ApiFailure("conflict");
    return { status: 200, body: GateLogEntrySchema.parse(saved) };
  }

  if (Date.parse(body.at) - ctx.now.getTime() > FIVE_MINUTES_MS) throw invalid(["at"]);
  if (!own(mockDb.campuses, ctx, body.campusId)) throw invalid(["campusId"]);
  switch (body.subjectKind) {
    case "visitor":
      if (!own(mockDb.visitorPasses, ctx, body.subjectRefId)) throw invalid(["subjectRefId"]);
      break;
    case "learner":
    case "staff":
      if (own(mockDb.roleProfiles, ctx, body.subjectRefId)?.kind !== body.subjectKind) {
        throw invalid(["subjectRefId"]);
      }
      break;
    case "vehicle":
      break;
  }

  if (body.correctsEntryId !== null) {
    if (!own(entries, ctx, body.correctsEntryId)) throw invalid(["correctsEntryId"]);
    if (
      entries.some(
        (row) => row.tenantId === ctx.tenantId && row.correctsEntryId === body.correctsEntryId,
      )
    ) {
      throw new ApiFailure("conflict");
    }
  }

  const entry = GateLogEntrySchema.parse({
    ...body,
    id: `gate-log-${globalThis.crypto.randomUUID()}`,
    tenantId: ctx.tenantId,
    recordedByStaffProfileId: ctx.staffProfileId,
  });
  entries.push(entry);
  return { status: 201, body: entry };
}

function createRestriction(ctx: WriteContext): WriteResult {
  const body = input(GateRestrictionCreateInputSchema, ctx.raw);
  if (body.learnerId !== null && !own(mockDb.learners, ctx, body.learnerId)) {
    throw invalid(["learnerId"]);
  }
  const row = GateRestrictionSchema.parse({
    ...body,
    id: `gate-restriction-${globalThis.crypto.randomUUID()}`,
    tenantId: ctx.tenantId,
    createdByStaffProfileId: ctx.staffProfileId,
    createdAt: ctx.now.toISOString(),
  });
  mockDb.gateRestrictions.push(row);
  return { status: 201, body: row };
}

function endRestriction(ctx: WriteContext, id: unknown): WriteResult {
  const row = found(own(mockDb.gateRestrictions, ctx, id));
  const { activeTo } = input(GateRestrictionEndInputSchema, ctx.raw);
  const today = tenantDate(ctx.tenantId, ctx.now);
  if (row.activeTo !== null && (row.activeTo <= today || activeTo >= row.activeTo)) {
    throw new ApiFailure("conflict");
  }
  if (activeTo < row.activeFrom) throw invalid(["activeTo"]);
  const next = GateRestrictionSchema.parse({ ...row, activeTo });
  mockDb.gateRestrictions[mockDb.gateRestrictions.indexOf(row)] = next;
  return { status: 200, body: next };
}

export const m60WriteHandlers = [
  post("/visitor-passes", MANAGE, createPass),
  post(
    "/visitor-passes/:id/check-in",
    MANAGE,
    passTransition("pre_registered", "checked_in", (ctx) => ({
      ...input(VisitorCheckInInputSchema, ctx.raw),
      checkedInAt: ctx.now.toISOString(),
    })),
  ),
  post(
    "/visitor-passes/:id/check-out",
    MANAGE,
    passTransition("checked_in", "checked_out", (ctx) => ({
      checkedOutAt: ctx.now.toISOString(),
    })),
  ),
  post(
    "/visitor-passes/:id/deny",
    MANAGE,
    passTransition("pre_registered", "denied", (ctx) => ({
      deniedReason: input(VisitorDenyInputSchema, ctx.raw).reason,
      deniedAt: ctx.now.toISOString(),
    })),
  ),
  post("/visitor-passes/:id/cancel", MANAGE, passTransition("pre_registered", "cancelled")),
  post("/gate-log", RECORD, recordGateEntry),
  post("/gate-restrictions", MANAGE, createRestriction),
  post("/gate-restrictions/:id/end", MANAGE, endRestriction),
];
