import {
  TripRoomPlacementInputSchema,
  TripStaysPlanInputSchema,
  TripStaysViewSchema,
  type Trip,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { input, tenantRow } from "./m53-writes";
import { canManageGroups } from "./m66-groups-store";
import { journeyParticipants, journeyStore, scopedJourneyTrip } from "./m66-journey-store";
import {
  buildStaysView,
  placementsForNight,
  staysStore,
  tripLocalNights,
  type StoredNightDuty,
  type StoredRoomPlacement,
  type StoredStayRoom,
} from "./m66-stays-store";
import { RECORD, writeM66, type Context, type RunResult } from "./m66-writes";
import { get, ok } from "./route";
import { newId } from "./write";

const READ = { module: "M66", permission: "m66.trips.read" } as const;

function ensureStayCheckpoints(trip: Trip, placeLabel: string): void {
  const { nights } = tripLocalNights(trip);
  const js = journeyStore();
  const existing = js.checkpoints.filter(
    (c) =>
      c.tripId === trip.id &&
      c.tripVersion === trip.currentVersion &&
      (c.kind === "night_check" || c.kind === "morning_check"),
  );
  const keys = new Set(existing.map((c) => `${c.stayNight}:${c.kind}`));
  let nextPos =
    Math.max(
      99,
      ...js.checkpoints
        .filter(
          (c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion && c.position >= 100,
        )
        .map((c) => c.position),
    ) + 1;
  for (const night of nights) {
    for (const [kind, label] of [
      ["night_check", `Night check ${night}`],
      ["morning_check", `Morning check ${night}`],
    ] as const) {
      if (!keys.has(`${night}:${kind}`)) {
        js.checkpoints.push({
          id: newId("trip-checkpoint"),
          tripId: trip.id,
          tripVersion: trip.currentVersion,
          position: nextPos++,
          kind,
          name: label,
          place: placeLabel,
          plannedAt: null,
          stayNight: night,
        });
      }
    }
  }
}

function saveStaysPlan(ctx: Context): RunResult {
  const trip = tenantRow(mockDb.trips, ctx.tenantId, ctx.id);
  if (!canManageGroups(ctx.viewer, trip)) throw new ApiFailure("not_found");
  const { nights } = tripLocalNights(trip);
  const nightSet = new Set(nights);
  const body = input(TripStaysPlanInputSchema, ctx.raw);
  if (
    body.tripVersion !== trip.currentVersion ||
    ["completed", "cancelled"].includes(trip.status)
  ) {
    throw new ApiFailure("conflict");
  }
  const ss = staysStore();
  if (body.rooms !== undefined && body.rooms !== null) {
    const hasPlacements = ss.placements.some(
      (p) => p.tripId === trip.id && p.tripVersion === trip.currentVersion,
    );
    if (hasPlacements || trip.status === "running") throw new ApiFailure("conflict");
    ss.rooms = ss.rooms.filter(
      (r) => !(r.tripId === trip.id && r.tripVersion === trip.currentVersion),
    );
    const rooms: StoredStayRoom[] = body.rooms.map((r, position) => ({
      id: newId("trip-room"),
      tripId: trip.id,
      tripVersion: trip.currentVersion,
      position,
      stayPlace: r.stayPlace,
      label: r.label,
      beds: r.beds,
      occupantKind: r.occupantKind,
    }));
    ss.rooms.push(...rooms);
  }
  const staffSet = new Set([trip.leaderStaffProfileId, ...trip.staffStaffProfileIds]);
  for (const d of body.duties) {
    if (!nightSet.has(d.night) || d.staffProfileIds.some((sid) => !staffSet.has(sid))) {
      throw new ApiFailure("conflict");
    }
  }
  ss.duties = ss.duties.filter(
    (d) => !(d.tripId === trip.id && d.tripVersion === trip.currentVersion),
  );
  const duties: StoredNightDuty[] = body.duties.flatMap((d) =>
    d.staffProfileIds.map((staffProfileId, position) => ({
      id: newId("trip-night-duty"),
      tripId: trip.id,
      tripVersion: trip.currentVersion,
      night: d.night,
      position,
      staffProfileId,
    })),
  );
  ss.duties.push(...duties);
  const firstPlace =
    body.rooms?.[0]?.stayPlace ??
    ss.rooms.find((r) => r.tripId === trip.id && r.tripVersion === trip.currentVersion)
      ?.stayPlace ??
    trip.title.slice(0, 100);
  ensureStayCheckpoints(trip, firstPlace);
  return {
    body: buildStaysView(ctx.viewer, trip),
    audits: [
      {
        targetType: "tripStaysPlan",
        targetId: trip.id,
        fields: ["tripVersion", "rooms", "duties"],
      },
    ],
    apply: () => undefined,
  };
}

function recordRoomPlacement(ctx: Context): RunResult {
  const trip = tenantRow(mockDb.trips, ctx.tenantId, ctx.id);
  if (!canManageGroups(ctx.viewer, trip)) throw new ApiFailure("not_found");
  const { nights } = tripLocalNights(trip);
  const body = input(TripRoomPlacementInputSchema, ctx.raw);
  if (
    body.tripVersion !== trip.currentVersion ||
    ["completed", "cancelled"].includes(trip.status) ||
    !nights.includes(body.fromNight)
  ) {
    throw new ApiFailure("conflict");
  }
  const roster = new Set(journeyParticipants(trip).map((p) => `${p.kind}:${p.refId}`));
  const key = `${body.personKind}:${body.personRefId}`;
  if (!roster.has(key)) throw new ApiFailure("conflict");
  const ss = staysStore();
  const room = ss.rooms.find(
    (r) => r.id === body.roomId && r.tripId === trip.id && r.tripVersion === trip.currentVersion,
  );
  if (!room) throw new ApiFailure("conflict");
  if ((body.personKind === "learner") !== (room.occupantKind === "learner")) {
    throw new ApiFailure("conflict");
  }
  const existing = ss.placements.filter(
    (p) => p.tripId === trip.id && p.tripVersion === trip.currentVersion,
  );
  const prior = placementsForNight(existing, body.fromNight).get(key);
  if (prior && prior.roomId !== room.id && !body.changeReason) {
    throw new ApiFailure("conflict");
  }
  const candidate: StoredRoomPlacement = {
    id: newId("trip-room-placement"),
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    personKind: body.personKind,
    personRefId: body.personRefId,
    roomId: room.id,
    fromNight: body.fromNight,
    changeReason: body.changeReason ?? null,
    recordedAt: ctx.now,
    recordedByStaffProfileId: ctx.staffId!,
  };
  const simulated = [...existing, candidate];
  for (const night of nights) {
    if (night < body.fromNight) continue;
    const map = placementsForNight(simulated, night);
    const used = [...map.entries()].filter(
      ([k, pl]) => roster.has(k) && pl.roomId === room.id,
    ).length;
    if (used > room.beds) throw new ApiFailure("conflict");
  }
  ss.placements.push(candidate);
  ensureStayCheckpoints(trip, room.stayPlace);
  return {
    body: buildStaysView(ctx.viewer, trip),
    status: 201,
    audits: [
      {
        targetType: "tripRoomPlacement",
        targetId: candidate.id,
        fields: ["tripId", "personKind", "roomId", "fromNight", "changeReason"],
      },
    ],
    apply: () => undefined,
  };
}

export const m66StaysHandlers = [
  get("/trips/:id/stays", READ, (ctx) => {
    const { trip } = scopedJourneyTrip(ctx.viewer, ctx.params["id"]);
    return ok(TripStaysViewSchema, buildStaysView(ctx.viewer, trip));
  }),
  writeM66("post", "/trips/:id/stays/plan", RECORD, saveStaysPlan),
  writeM66("post", "/trips/:id/room-placements", RECORD, recordRoomPlacement),
];
