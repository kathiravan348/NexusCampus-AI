import {
  TripCreateInputSchema,
  TripInputSchema,
  TripSchema,
  TripLifecycleInputSchema,
  TripVersionInputSchema,
  TripVersionSchema,
  type Trip,
  type TripInput,
  type TripVersionInput,
  type TripStatus,
} from "@nexus/contracts";
import { ApiFailure, apiError, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { departureCleared } from "./m66-journey-store";
import { validateMockSourceLink } from "./m66-occasions-store";
import { requireReady } from "./m66-readiness-store";
import { activeProfile, create, input, tenantRow, update } from "./m53-writes";
import { found } from "./route";
import { appendAudit, json, newId, writeRoute } from "./write";

export const MANAGE = "m66.trips.manage";
export const FAMILY = "m66.consent.give";
export const RECORD = "m66.rollcall.record";
export interface Context {
  viewer: Viewer;
  tenantId: string;
  staffId: string | undefined;
  guardian: boolean;
  id: string | undefined;
  params: Record<string, string | undefined>;
  raw: unknown;
  now: string;
  today: string;
}
type Result = ReturnType<typeof create>;
/** A write that adds several rows: each is audited, and `body` is the response. */
export interface RunResult {
  body: object;
  status?: 200 | 201;
  audits: { targetType: string; targetId: string; fields: string[] }[];
  apply: () => void;
}
const states = new WeakMap<
  object,
  {
    rows: Map<string, object & { learnerId?: string }>;
    pending: Map<string, Promise<unknown>>;
  }
>();

export function writeM66(
  method: "post" | "patch",
  path: string,
  permission: string,
  action: (ctx: Context) => Result | RunResult | Response,
) {
  return writeRoute(
    method,
    path,
    { module: "M66", permission: null },
    async ({ viewer, request, url, params }) => {
      const { tenantId, userId, personId } = viewer;
      const used = viewer.permissions.has(MANAGE) ? MANAGE : permission;
      if (!viewer.permissions.has(used)) throw new ApiFailure("forbidden");
      const now = new Date().toISOString();
      const today = tenantDate(tenantId, new Date(now));
      const profiles = mockDb.roleProfiles.filter(
        (p) => p.personId === personId && activeProfile(tenantId, today, p),
      );
      const staff = profiles.find((p) => p.kind === "staff");
      const guardian = profiles.some((p) => p.kind === "guardian");
      if (
        used === FAMILY
          ? !guardian && !(path === "/trip-consents" && profiles.some((p) => p.kind === "learner"))
          : !staff
      )
        throw new ApiFailure("forbidden");
      const key = request.headers.get("Idempotency-Key")?.trim();
      if (permission !== RECORD && !key)
        return apiError(422, "invalid_request", [
          { path: "Idempotency-Key", message: "Invalid field" },
        ]);
      const replay =
        permission === RECORD
          ? null
          : JSON.stringify([tenantId, userId, method, url.pathname, key]);
      const raw: unknown = await request.json().catch(() => undefined);
      let state = states.get(mockDb.trips);
      if (!state) {
        state = { rows: new Map(), pending: new Map() };
        states.set(mockDb.trips, state);
      }
      const { rows, pending } = state;
      const write = (pending.get(tenantId) ?? Promise.resolve()).then(async () => {
        const cached = replay === null ? undefined : rows.get(replay);
        if (cached) {
          if (
            used === FAMILY &&
            (!cached.learnerId || !ownLearnerIds(viewer).has(cached.learnerId))
          )
            throw new ApiFailure("not_found");
          return json(cached);
        }
        const result = action({
          viewer,
          tenantId,
          staffId: staff?.id,
          guardian,
          id: params["id"],
          params,
          raw,
          now,
          today,
        });
        if (result instanceof Response) return result;
        if ("audits" in result) {
          for (const target of result.audits)
            await appendAudit(viewer, { module: "M66", action: used, ...target });
          result.apply();
          if (replay !== null) rows.set(replay, result.body);
          return json(result.body, result.status ?? 200);
        }
        await appendAudit(viewer, {
          module: "M66",
          action: used,
          targetType: result.targetType,
          targetId: result.row.id,
          fields: result.fields,
        });
        result.apply();
        if (replay !== null) rows.set(replay, result.row);
        return json(result.row, result.status);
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
    },
  );
}

function references(ctx: Context, body: TripInput, current?: Trip) {
  tenantRow(mockDb.campuses, ctx.tenantId, body.campusId);
  for (const id of [body.leaderStaffProfileId, ...body.staffStaffProfileIds]) {
    const staff = tenantRow(mockDb.roleProfiles, ctx.tenantId, id);
    if (staff.kind !== "staff" || !activeProfile(ctx.tenantId, ctx.today, staff))
      throw new ApiFailure("not_found");
  }
  for (const id of body.learnerIds) tenantRow(mockDb.learners, ctx.tenantId, id);
  validateMockSourceLink(ctx.viewer, body.occasionKind, body.sourceRefId, current);
}

function version(ctx: Context, trip: Trip, body: TripVersionInput) {
  return input(TripVersionSchema, {
    ...body,
    id: newId("trip-version"),
    tenantId: ctx.tenantId,
    tripId: trip.id,
    version: trip.currentVersion,
    createdAt: ctx.now,
    overnight:
      tenantDate(ctx.tenantId, new Date(body.departsAt)) !==
      tenantDate(ctx.tenantId, new Date(body.returnsAt)),
  });
}

export function currentVersion(trip: Trip) {
  return found(
    mockDb.tripVersions.find(
      (v) =>
        v.tenantId === trip.tenantId && v.tripId === trip.id && v.version === trip.currentVersion,
    ),
  );
}

function createTrip(ctx: Context) {
  const body = input(TripCreateInputSchema, ctx.raw);
  references(ctx, body.trip);
  const row = input(TripSchema, {
    ...body.trip,
    id: newId("trip"),
    tenantId: ctx.tenantId,
    status: "planning",
    currentVersion: 1,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  const plan = version(ctx, row, { ...body.version, changeSummary: null });
  const result = create(mockDb.trips, row, "trip");
  return {
    ...result,
    apply: () => {
      result.apply();
      mockDb.tripVersions.push(plan);
    },
  };
}

function patchTrip(ctx: Context) {
  const old = tenantRow(mockDb.trips, ctx.tenantId, ctx.id);
  const body = input(TripInputSchema, ctx.raw);
  if (old.status !== "planning" && old.status !== "open_for_consent")
    throw new ApiFailure("conflict");
  references(ctx, body, old);
  const row = input(TripSchema, { ...old, ...body, updatedAt: ctx.now });
  return update(mockDb.trips, old, row, "trip", Object.keys(body));
}

function addVersion(ctx: Context) {
  const old = tenantRow(mockDb.trips, ctx.tenantId, ctx.id);
  const body = input(TripVersionInputSchema, ctx.raw);
  if (["running", "completed", "cancelled"].includes(old.status)) throw new ApiFailure("conflict");
  const trip = input(TripSchema, {
    ...old,
    currentVersion: old.currentVersion + 1,
    status: old.status === "confirmed" ? "open_for_consent" : old.status,
    updatedAt: ctx.now,
  });
  const row = version(ctx, trip, body);
  const result = create(mockDb.tripVersions, row, "tripVersion");
  return {
    ...result,
    apply: () => {
      result.apply();
      mockDb.trips[mockDb.trips.indexOf(old)] = trip;
    },
  };
}

function status(ctx: Context) {
  const old = tenantRow(mockDb.trips, ctx.tenantId, ctx.id);
  const { action } = input(TripLifecycleInputSchema, ctx.raw);
  const transitions = {
    open_consent: ["planning", "open_for_consent"],
    confirm: ["open_for_consent", "confirmed"],
    start: ["confirmed", "running"],
    complete: ["running", "completed"],
  } as const;
  let next: TripStatus;
  if (action === "cancel") {
    if (["completed", "cancelled"].includes(old.status)) throw new ApiFailure("conflict");
    next = "cancelled";
  } else {
    const [from, to] = transitions[action];
    if (old.status !== from) throw new ApiFailure("conflict");
    if (
      action === "open_consent" &&
      !mockDb.riskAssessments.some(
        (r) =>
          r.tenantId === ctx.tenantId &&
          r.tripVersionId === currentVersion(old).id &&
          r.approvedAt !== null,
      )
    )
      throw new ApiFailure("conflict");
    if (action === "confirm" || action === "start") requireReady(ctx.viewer, old, ctx.staffId);
    if (action === "start" && !departureCleared(old)) throw new ApiFailure("conflict");
    next = to;
  }
  const row = input(TripSchema, { ...old, status: next, updatedAt: ctx.now });
  return update(mockDb.trips, old, row, "trip", ["status", "updatedAt"]);
}

export const m66WriteHandlers = [
  writeM66("post", "/trips", MANAGE, createTrip),
  writeM66("patch", "/trips/:id", MANAGE, patchTrip),
  writeM66("post", "/trips/:id/versions", MANAGE, addVersion),
  writeM66("post", "/trips/:id/status", MANAGE, status),
];
