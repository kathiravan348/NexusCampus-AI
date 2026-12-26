import {
  BoardingScanInputSchema,
  BoardingScanSchema,
  DelayAlertInputSchema,
  DelayAlertSchema,
  type StopAssignment,
  type TransportTrip,
} from "@nexus/contracts";
import type { ZodType } from "zod";
import { type Viewer, ApiFailure, apiError, tenantDate } from "../context";
import { mockDb } from "../db";
import { found } from "./route";
import { appendAudit, json, newId, writeRoute } from "./write";

export const MANAGE = "m52.transport.manage";

export interface Context {
  viewer: Viewer;
  tenantId: string;
  staffId: string;
  id: string | undefined;
  raw: unknown;
  now: string;
}

export interface Result {
  row: { id: string };
  /** The answer, when it is not the changed row itself. */
  body?: unknown;
  status: 200 | 201;
  targetType: string;
  fields: string[];
  apply: () => void;
}

const states = new WeakMap<
  object,
  {
    rows: Map<string, unknown>;
    pending: Map<string, Promise<unknown>>;
  }
>();

export function input<T>(schema: ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw apiError(
      422,
      "invalid_request",
      parsed.error.issues.map(({ path }) => ({
        path: path.join(".") || "body",
        message: "Invalid field",
      })),
    );
  }
  return parsed.data;
}

export function tenantRow<T extends { tenantId: string; id: string }>(
  rows: readonly T[],
  tenantId: string,
  id: string | null | undefined,
): T {
  return found(rows.find((row) => row.tenantId === tenantId && row.id === id));
}

export function writeM52(
  method: "post" | "patch",
  path: string,
  permission: string,
  action: (ctx: Context) => Result | Response,
  scan = false,
) {
  return writeRoute(method, path, { module: "M52", permission }, async (ctx) => {
    const { viewer, request, url, params } = ctx;
    const { tenantId, userId, personId } = viewer;
    const today = tenantDate(tenantId, new Date());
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
    if (!scan && !key)
      return apiError(422, "invalid_request", [
        { path: "Idempotency-Key", message: "Invalid field" },
      ]);
    const replay = scan ? null : JSON.stringify([tenantId, userId, method, url.pathname, key]);
    const raw: unknown = await request.json().catch(() => undefined);
    let state = states.get(mockDb.transportRoutes);
    if (!state) {
      state = { rows: new Map(), pending: new Map() };
      states.set(mockDb.transportRoutes, state);
    }
    const { rows, pending } = state;
    const write = (pending.get(tenantId) ?? Promise.resolve()).then(async () => {
      const cached = replay === null ? undefined : rows.get(replay);
      if (cached) return json(cached);
      const result = action({
        viewer,
        tenantId,
        staffId: staff.id,
        id: params["id"],
        raw,
        now: new Date().toISOString(),
      });
      if (result instanceof Response) return result;
      result.apply();
      await appendAudit(viewer, {
        module: "M52",
        action: permission,
        targetType: result.targetType,
        targetId: result.row.id,
        fields: result.fields,
      });
      const answer = result.body ?? result.row;
      if (replay !== null) rows.set(replay, answer);
      return json(answer, result.status);
    });
    const tail = write.catch(() => undefined);
    pending.set(tenantId, tail);
    try {
      return await write;
    } catch (error) {
      if (error instanceof Response) return error;
      throw error;
    } finally {
      if (pending.get(tenantId) === tail) pending.delete(tenantId);
    }
  });
}

export function create<T extends { id: string }>(rows: T[], row: T, targetType: string): Result {
  return {
    row,
    status: 201,
    targetType,
    fields: Object.keys(row),
    apply: () => {
      rows.push(row);
    },
  };
}

export function update<T extends { id: string }>(
  rows: T[],
  old: T,
  row: T,
  targetType: string,
  fields: string[],
): Result {
  return {
    row,
    status: 200,
    targetType,
    fields,
    apply: () => {
      rows[rows.indexOf(old)] = row;
    },
  };
}

function validForTrip(row: StopAssignment, trip: TransportTrip) {
  return (
    row.tenantId === trip.tenantId &&
    row.routeId === trip.routeId &&
    row.validFrom <= trip.date &&
    (row.validTo === null || row.validTo >= trip.date)
  );
}

/** A scan taken during the trip is kept even when it arrives after the trip was ended. */
function takesScan(trip: TransportTrip, at: string): boolean {
  if (trip.status === "running") return true;
  return (
    trip.status === "completed" &&
    Date.parse(at) >= Date.parse(trip.startedAt!) &&
    Date.parse(at) <= Date.parse(trip.endedAt!)
  );
}

export const dutyStaff = new WeakMap<
  TransportTrip,
  { takerId: string | null; backupId: string | null }
>();
export function recordScan(ctx: Context) {
  const body = input(BoardingScanInputSchema, ctx.raw);
  const existing = mockDb.boardingScans.find(
    (row) => row.tenantId === ctx.tenantId && row.clientId === body.clientId,
  );
  if (existing) {
    if (
      existing.deviceId !== body.deviceId ||
      existing.recordedByStaffProfileId !== ctx.staffId ||
      existing.tripId !== body.tripId ||
      existing.learnerId !== body.learnerId ||
      existing.stopId !== body.stopId ||
      existing.event !== body.event
    )
      throw new ApiFailure("conflict");
    return json(input(BoardingScanSchema, existing));
  }
  const trip = tenantRow(mockDb.transportTrips, ctx.tenantId, body.tripId);
  const route = tenantRow(mockDb.transportRoutes, ctx.tenantId, trip.routeId);
  tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
  found(route.stops.find((stop) => stop.id === body.stopId));
  if (
    !takesScan(trip, body.at) ||
    !mockDb.stopAssignments.some(
      (row) => validForTrip(row, trip) && row.learnerId === body.learnerId,
    )
  )
    throw new ApiFailure("conflict");
  if (
    dutyStaff.get(trip)?.takerId &&
    mockDb.boardingScans.some(
      (x) =>
        x.tenantId === ctx.tenantId &&
        x.tripId === trip.id &&
        x.learnerId === body.learnerId &&
        (x.event === body.event || x.event === "absent" || body.event === "absent"),
    )
  )
    throw new ApiFailure("conflict");
  return create(
    mockDb.boardingScans,
    input(BoardingScanSchema, {
      ...body,
      id: newId("boarding-scan"),
      tenantId: ctx.tenantId,
      recordedByStaffProfileId: ctx.staffId,
    }),
    "boardingScan",
  );
}
export const m52TripWriteHandlers = [
  writeM52("post", "/boarding-scans", "m52.boarding.record", recordScan, true),
  writeM52("post", "/delay-alerts", MANAGE, (ctx) => {
    const body = input(DelayAlertInputSchema, ctx.raw);
    const trip = tenantRow(mockDb.transportTrips, ctx.tenantId, body.tripId);
    if (trip.status !== "scheduled" && trip.status !== "running") throw new ApiFailure("conflict");
    const learnerIds = new Set(
      mockDb.stopAssignments.filter((row) => validForTrip(row, trip)).map((row) => row.learnerId),
    );
    const persons = new Set(
      mockDb.learners
        .filter((row) => row.tenantId === ctx.tenantId && learnerIds.has(row.id))
        .map((row) => row.personId),
    );
    const guardians = new Set(
      mockDb.guardianRelationships
        .filter((row) => row.tenantId === ctx.tenantId && persons.has(row.learnerPersonId))
        .map((row) => row.guardianPersonId),
    );
    return create(
      mockDb.delayAlerts,
      input(DelayAlertSchema, {
        ...body,
        id: newId("delay-alert"),
        tenantId: ctx.tenantId,
        sentAt: ctx.now,
        sentByStaffProfileId: ctx.staffId,
        recipients: guardians.size,
        // The demo has no delivery log: every guardian counts as reached.
        delivered: guardians.size,
        failed: 0,
      }),
      "delayAlert",
    );
  }),
];
