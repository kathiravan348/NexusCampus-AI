import {
  TripGroupsPlanInputSchema,
  TripGroupsViewSchema,
  TripPlacementInputSchema,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { input, tenantRow } from "./m53-writes";
import { m66StudentLeaderHandlers } from "./m66-groups-leaders";
import {
  activeStaffId,
  busesInTransit,
  canManageGroups,
  groupsStore,
  latestPlacements,
  type StoredBus,
  type StoredGroup,
  type StoredPlacement,
} from "./m66-groups-store";
import { buildFamilyGroupsView, buildGroupsView } from "./m66-groups-view";
import { journeyParticipants } from "./m66-journey-store";
import { RECORD, writeM66, type Context, type RunResult } from "./m66-writes";
import { get, ok } from "./route";
import { newId } from "./write";

const READ = { module: "M66", permission: "m66.trips.read" } as const;

function saveGroupsPlan(ctx: Context): RunResult {
  const trip = tenantRow(mockDb.trips, ctx.tenantId, ctx.id);
  if (!canManageGroups(ctx.viewer, trip)) throw new ApiFailure("not_found");
  const body = input(TripGroupsPlanInputSchema, ctx.raw);
  const gs = groupsStore();
  if (
    body.tripVersion !== trip.currentVersion ||
    ["running", "completed", "cancelled"].includes(trip.status) ||
    gs.placements.some((p) => p.tripId === trip.id && p.tripVersion === trip.currentVersion)
  ) {
    throw new ApiFailure("conflict");
  }
  const staffSet = new Set([trip.leaderStaffProfileId, ...trip.staffStaffProfileIds]);
  if (body.groups.some((g) => !staffSet.has(g.staffProfileId))) throw new ApiFailure("conflict");
  for (const b of body.buses) {
    if (b.vehicleId) {
      const veh = tenantRow(mockDb.vehicles, ctx.tenantId, b.vehicleId);
      if (b.seats > veh.seats) throw new ApiFailure("conflict");
    }
  }
  gs.groups = gs.groups.filter(
    (g) => !(g.tripId === trip.id && g.tripVersion === trip.currentVersion),
  );
  gs.buses = gs.buses.filter(
    (b) => !(b.tripId === trip.id && b.tripVersion === trip.currentVersion),
  );
  const buses: StoredBus[] = body.buses.map((b, position) => ({
    id: newId("trip-bus"),
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    position,
    label: b.label,
    seats: b.seats,
    vehicleId: b.vehicleId ?? null,
    studentLeaderLearnerId: null,
    studentLeaderMinAge: null,
    studentLeaderActive: false,
  }));
  const groups: StoredGroup[] = body.groups.map((g, position) => ({
    id: newId("trip-group"),
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    busId: buses[g.busIndex]!.id,
    position,
    label: g.label,
    staffProfileId: g.staffProfileId,
  }));
  gs.buses.push(...buses);
  gs.groups.push(...groups);
  return {
    body: buildGroupsView(ctx.viewer, trip),
    audits: [
      {
        targetType: "tripGroupsPlan",
        targetId: trip.id,
        fields: ["tripVersion", "buses", "groups"],
      },
    ],
    apply: () => undefined,
  };
}

function recordPlacement(ctx: Context): RunResult {
  const trip = tenantRow(mockDb.trips, ctx.tenantId, ctx.id);
  if (!canManageGroups(ctx.viewer, trip)) throw new ApiFailure("not_found");
  const body = input(TripPlacementInputSchema, ctx.raw);
  if (
    body.tripVersion !== trip.currentVersion ||
    ["completed", "cancelled"].includes(trip.status)
  ) {
    throw new ApiFailure("conflict");
  }
  const roster = new Set(journeyParticipants(trip).map((p) => `${p.kind}:${p.refId}`));
  const key = `${body.personKind}:${body.personRefId}`;
  if (!roster.has(key)) throw new ApiFailure("conflict");
  const gs = groupsStore();
  const bus = gs.buses.find(
    (b) => b.id === body.busId && b.tripId === trip.id && b.tripVersion === trip.currentVersion,
  );
  if (!bus) throw new ApiFailure("conflict");
  if (
    body.groupId &&
    !gs.groups.some(
      (g) =>
        g.id === body.groupId &&
        g.tripId === trip.id &&
        g.tripVersion === trip.currentVersion &&
        g.busId === bus.id,
    )
  ) {
    throw new ApiFailure("conflict");
  }
  const latest = latestPlacements(
    gs.placements.filter((p) => p.tripId === trip.id && p.tripVersion === trip.currentVersion),
  );
  const leaving = latest.get(key)?.busId;
  // A first place before the trip runs moves nobody, and without it the trip could never start.
  const firstPlace = leaving === undefined && trip.status !== "running";
  if (!firstPlace && busesInTransit(trip, new Set(leaving ? [bus.id, leaving] : [bus.id])))
    throw new ApiFailure("conflict");
  const already = leaving === bus.id;
  const used = [...latest.entries()].filter(
    ([k, pl]) => roster.has(k) && pl.busId === bus.id,
  ).length;
  if (!already && used + 1 > bus.seats) throw new ApiFailure("conflict");
  const row: StoredPlacement = {
    id: newId("trip-placement"),
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    personKind: body.personKind,
    personRefId: body.personRefId,
    busId: bus.id,
    groupId: body.groupId ?? null,
    effectiveAt: ctx.now,
    recordedByStaffProfileId: ctx.staffId!,
  };
  gs.placements.push(row);
  return {
    body: buildGroupsView(ctx.viewer, trip),
    status: 201,
    audits: [
      {
        targetType: "tripPlacement",
        targetId: row.id,
        fields: ["tripId", "personKind", "busId", "groupId"],
      },
    ],
    apply: () => undefined,
  };
}

export const m66GroupsHandlers = [
  get("/trips/:id/groups", READ, (ctx) => {
    const trip = tenantRow(mockDb.trips, ctx.viewer.tenantId, ctx.params["id"]);
    const campus = tenantRow(mockDb.campuses, ctx.viewer.tenantId, trip.campusId);
    const sid = activeStaffId(ctx.viewer);
    const isStaff =
      sid !== undefined &&
      (trip.leaderStaffProfileId === sid || trip.staffStaffProfileIds.includes(sid));
    if (
      allowedAt(ctx.viewer, "m66.trips.manage", campus.institutionId, campus.id) ||
      (isStaff && allowedAt(ctx.viewer, READ.permission, campus.institutionId, campus.id))
    ) {
      return ok(TripGroupsViewSchema, buildGroupsView(ctx.viewer, trip));
    }
    return ok(TripGroupsViewSchema, buildFamilyGroupsView(ctx.viewer, trip));
  }),
  writeM66("post", "/trips/:id/groups/plan", RECORD, saveGroupsPlan),
  writeM66("post", "/trips/:id/placements", RECORD, recordPlacement),
  ...m66StudentLeaderHandlers,
];
