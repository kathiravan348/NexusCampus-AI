import {
  LinkedTripOccasionKindSchema,
  TripOccasionPrefillSchema,
  TripOccasionSyncSchema,
  type LinkedTripOccasionKind,
  type Trip,
  type TripOccasionPrefill,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import {
  buildSyncView,
  fullTripScope,
  occasionLearnerNames,
  resolveMockSource,
} from "./m66-occasions-store";
import { MANAGE, writeM66, type Context, type RunResult } from "./m66-writes";
import { get, ok, param } from "./route";

const M66_READ = "m66.trips.read";

function applySync(ctx: Context): RunResult {
  const trip = ofTenant(mockDb.trips, ctx.tenantId).find((t) => t.id === ctx.id);
  if (!trip) throw new ApiFailure("not_found");
  if (trip.status !== "planning" && trip.status !== "open_for_consent") {
    throw new ApiFailure("conflict");
  }
  const kind = trip.occasionKind ?? "trip";
  const sourceRefId = trip.sourceRefId ?? null;
  if (!["event", "match", "exam"].includes(kind) || !sourceRefId) {
    throw new ApiFailure("conflict");
  }
  const resolved = resolveMockSource(ctx.viewer, kind as LinkedTripOccasionKind, sourceRefId);
  // Applying a list that this person sees only in part would drop learners without saying so.
  if (resolved.learnerIds.length === 0 || resolved.hiddenLearnerIds.length > 0)
    throw new ApiFailure("conflict");
  const updated: Trip = { ...trip, learnerIds: resolved.learnerIds, updatedAt: ctx.now };
  const idx = mockDb.trips.indexOf(trip);
  mockDb.trips[idx] = updated;
  return {
    body: buildSyncView(ctx.viewer, updated),
    audits: [{ targetType: "trip", targetId: trip.id, fields: ["learnerIds"] }],
    apply: () => undefined,
  };
}

export const m66OccasionsHandlers = [
  get("/trips/occasion-prefill", { module: "M66", permission: MANAGE }, (ctx) => {
    const rawKind = param(ctx.url, "kind");
    const parsedKind = LinkedTripOccasionKindSchema.safeParse(rawKind);
    const sourceId = param(ctx.url, "sourceId") ?? "";
    if (!parsedKind.success || !sourceId) {
      throw new ApiFailure("invalid_request", [{ path: "kind", message: "Invalid field" }]);
    }
    const resolved = resolveMockSource(ctx.viewer, parsedKind.data, sourceId);
    const learners = occasionLearnerNames(ctx.viewer.tenantId, resolved.learnerIds);
    const out: TripOccasionPrefill = {
      occasionKind: resolved.occasionKind,
      sourceRefId: resolved.sourceRefId,
      sourceTitle: resolved.sourceTitle,
      sourceStatus: resolved.sourceStatus,
      sourceCancelled: resolved.sourceCancelled,
      campusId: resolved.campusId,
      suggestedTitle: resolved.suggestedTitle,
      suggestedDestination: resolved.suggestedDestination,
      suggestedDepartsAt: resolved.suggestedDepartsAt,
      suggestedReturnsAt: resolved.suggestedReturnsAt,
      learnerIds: learners.map((l) => l.learnerId),
      learners,
    };
    return ok(TripOccasionPrefillSchema, out);
  }),
  get("/trips/:id/occasion-sync", { module: "M66", permission: M66_READ }, (ctx) => {
    const trip = ofTenant(mockDb.trips, ctx.viewer.tenantId).find((t) => t.id === ctx.params["id"]);
    if (!trip || !fullTripScope(ctx.viewer, trip)) throw new ApiFailure("not_found");
    return ok(TripOccasionSyncSchema, buildSyncView(ctx.viewer, trip));
  }),
  writeM66("post", "/trips/:id/occasion-sync", MANAGE, applySync),
];
