import {
  ClinicVisitCloseInputSchema,
  ClinicVisitOpenInputSchema,
  ClinicVisitSchema,
  MedicationAdministrationInputSchema,
  MedicationAdministrationSchema,
} from "@nexus/contracts";
import type { ZodType } from "zod";
import { ApiFailure, apiError, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { campusesWithin, healthPlaces, learnersWithin } from "./m61Places";
import { found, type RouteContext } from "./route";
import { appendAudit, json, writeRoute } from "./write";

export const RECORD_HEALTH = "m61.health.record";
const ADMINISTER = "m61.medication.administer";

export interface HealthWriteContext {
  readonly viewer: Viewer;
  readonly tenantId: string;
  readonly staffProfileId: string;
  readonly now: Date;
  readonly raw: unknown;
}

interface WriteResult {
  readonly status: 200 | 201;
  readonly row: { readonly id: string };
  readonly targetType: string;
  readonly fields: readonly string[];
  readonly apply: () => void;
}

interface ReplayState {
  readonly rows: Map<string, { row: WriteResult["row"]; status: 200 | 201; body: string }>;
  readonly pending: Map<string, Promise<unknown>>;
}

// A fresh mock database also starts with an empty replay cache.
const replayStates = new WeakMap<object, ReplayState>();

export function invalidHealthInput(...paths: string[]) {
  return apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid field" })),
  );
}

export function healthInput<T>(schema: ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw invalidHealthInput(...parsed.error.issues.map(({ path }) => path.join(".") || "body"));
  }
  return parsed.data;
}

export function ownHealthRow<T extends { readonly id: string; readonly tenantId: string }>(
  rows: readonly T[],
  ctx: HealthWriteContext,
  id: unknown,
): T | undefined {
  return rows.find((row) => row.tenantId === ctx.tenantId && row.id === id);
}

/** A record of a learner at a place of the right to record. */
export function reachableHealthRow<T extends { id: string; tenantId: string; learnerId: string }>(
  rows: readonly T[],
  ctx: HealthWriteContext,
  id: unknown,
  ...rights: string[]
): T | undefined {
  const row = ownHealthRow(rows, ctx, id);
  const within = learnersWithin(ctx.viewer, RECORD_HEALTH, ...rights);
  return row && within.has(row.learnerId) ? row : undefined;
}

export const healthLearner = (ctx: HealthWriteContext, id: string) =>
  learnersWithin(ctx.viewer, RECORD_HEALTH).has(id)
    ? ownHealthRow(mockDb.learners, ctx, id)
    : undefined;

export const healthCampus = (ctx: HealthWriteContext, id: string) =>
  campusesWithin(ctx.viewer, RECORD_HEALTH).has(id);

export const healthId = (prefix: string) => `${prefix}-${globalThis.crypto.randomUUID()}`;

export function writeM61(
  method: "post" | "patch",
  path: string,
  permissions: readonly (typeof RECORD_HEALTH | typeof ADMINISTER)[],
  idempotency: "required" | "optional" | "clientId",
  action: (ctx: HealthWriteContext, id: string | undefined) => WriteResult | Response,
  strictReplay = false,
) {
  return writeRoute(method, path, { module: "M61", permission: null }, async (route) => {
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
    if (
      (idempotency === "required" && !key) ||
      (strictReplay && key && (key.length > 128 || /[^\x20-\x7e]/.test(key)))
    ) {
      throw invalidHealthInput("Idempotency-Key");
    }
    const replayKey =
      idempotency !== "clientId" && key
        ? JSON.stringify([tenantId, userId, method, url.pathname, key])
        : null;
    const raw: unknown = await request.json().catch(() => undefined);

    const table = mockDb.clinicVisits;
    let state = replayStates.get(table);
    if (!state) {
      state = { rows: new Map(), pending: new Map() };
      replayStates.set(table, state);
    }

    // Serialize M61 writes per tenant while the audit hash is calculated.
    const { rows, pending } = state;
    const write = (pending.get(tenantId) ?? Promise.resolve()).then(async () => {
      const cached = replayKey === null ? undefined : rows.get(replayKey);
      if (cached) {
        if (strictReplay && cached.body !== JSON.stringify(raw)) throw new ApiFailure("conflict");
        return json(cached.row, strictReplay ? cached.status : 200);
      }

      const result = action(
        { viewer, tenantId, staffProfileId: staff.id, now: new Date(), raw },
        params["id"],
      );
      if (result instanceof Response) return result;
      await appendAudit(viewer, {
        module: "M61",
        action: permission,
        targetType: result.targetType,
        targetId: result.row.id,
        fields: result.fields,
      });
      result.apply();
      if (replayKey !== null) {
        rows.set(replayKey, {
          row: result.row,
          status: result.status,
          body: JSON.stringify(raw) ?? "",
        });
      }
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
  ctx: HealthWriteContext,
  clientId: string,
  actor: (row: T) => string,
): Response | undefined {
  const row = rows.find((item) => item.tenantId === ctx.tenantId && item.clientId === clientId);
  if (!row) return undefined;
  if (actor(row) !== ctx.staffProfileId) throw new ApiFailure("conflict");
  return json(row);
}

function openVisit(ctx: HealthWriteContext): WriteResult | Response {
  const body = healthInput(ClinicVisitOpenInputSchema, ctx.raw);
  const visits = mockDb.clinicVisits;
  const replay = ownReplay(visits, ctx, body.clientId, (visit) => visit.seenByStaffProfileId);
  if (replay) return replay;

  if (!healthCampus(ctx, body.campusId)) throw invalidHealthInput("campusId");
  const profile = ownHealthRow(mockDb.roleProfiles, ctx, body.patientRefId);
  if (profile?.kind !== body.patientKind) throw invalidHealthInput("patientRefId");
  if (Date.parse(body.arrivedAt) > ctx.now.getTime() + 5 * 60_000) {
    throw invalidHealthInput("arrivedAt");
  }

  const now = ctx.now.toISOString();
  const row = healthInput(ClinicVisitSchema, {
    ...body,
    id: healthId("clinic-visit"),
    tenantId: ctx.tenantId,
    leftAt: null,
    assessment: null,
    outcome: null,
    guardianNotifiedAt: null,
    seenByStaffProfileId: ctx.staffProfileId,
    createdAt: now,
    updatedAt: now,
  });
  return {
    status: 201,
    row,
    targetType: "clinicVisit",
    fields: Object.keys(row),
    apply: () => visits.push(row),
  };
}

function closeVisit(ctx: HealthWriteContext, id: string | undefined): WriteResult {
  const visits = mockDb.clinicVisits;
  const places = healthPlaces(ctx.viewer, RECORD_HEALTH);
  const own = ownHealthRow(visits, ctx, id);
  const visit = found(own && places.visit(own) ? own : undefined);
  if (visit.leftAt !== null) throw new ApiFailure("conflict");

  const body = healthInput(ClinicVisitCloseInputSchema, ctx.raw);
  const row = healthInput(ClinicVisitSchema, {
    ...visit,
    ...body,
    updatedAt: ctx.now.toISOString(),
  });
  return {
    status: 200,
    row,
    targetType: "clinicVisit",
    fields: [...Object.keys(body), "updatedAt"],
    apply: () => {
      visits[visits.indexOf(visit)] = row;
    },
  };
}

function recordDose(ctx: HealthWriteContext): WriteResult | Response {
  const body = healthInput(MedicationAdministrationInputSchema, ctx.raw);
  const doses = mockDb.medicationAdministrations;
  const replay = ownReplay(doses, ctx, body.clientId, (dose) => dose.givenByStaffProfileId);
  if (replay) return replay;

  const order = reachableHealthRow(mockDb.medicationOrders, ctx, body.orderId, ADMINISTER);
  if (!order) throw invalidHealthInput("orderId");
  const givenOn = tenantDate(ctx.tenantId, new Date(body.givenAt));
  if (givenOn < order.startsOn || (order.endsOn !== null && givenOn > order.endsOn)) {
    throw invalidHealthInput("givenAt");
  }

  const row = healthInput(MedicationAdministrationSchema, {
    ...body,
    id: healthId("medication-administration"),
    tenantId: ctx.tenantId,
    givenByStaffProfileId: ctx.staffProfileId,
  });
  return {
    status: 201,
    row,
    targetType: "medicationAdministration",
    fields: Object.keys(row),
    apply: () => doses.push(row),
  };
}

export const m61WriteHandlers = [
  writeM61("post", "/clinic-visits", [RECORD_HEALTH], "clientId", openVisit),
  writeM61("post", "/clinic-visits/:id/close", [RECORD_HEALTH], "optional", closeVisit),
  writeM61(
    "post",
    "/medication-administrations",
    [ADMINISTER, RECORD_HEALTH],
    "clientId",
    recordDose,
  ),
];
