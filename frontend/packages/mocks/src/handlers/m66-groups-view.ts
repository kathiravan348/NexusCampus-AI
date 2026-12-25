import { TripGroupsViewSchema, type Trip, type TripGroupsView } from "@nexus/contracts";
import { ApiFailure, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { familyTripIds } from "./m66";
import { canManageGroups, groupsStore, latestPlacements, LEAD } from "./m66-groups-store";
import { journeyParticipants, journeyStore, staffName } from "./m66-journey-store";

export function buildGroupsView(viewer: Viewer, trip: Trip): TripGroupsView {
  const gs = groupsStore();
  const js = journeyStore();
  const buses = gs.buses
    .filter((b) => b.tripId === trip.id && b.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
  const groups = gs.groups
    .filter((g) => g.tripId === trip.id && g.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
  const latest = latestPlacements(
    gs.placements.filter((p) => p.tripId === trip.id && p.tripVersion === trip.currentVersion),
  );
  const busById = new Map(buses.map((b) => [b.id, b]));
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const roster = journeyParticipants(trip);
  const rosterMap = new Map(roster.map((p) => [`${p.kind}:${p.refId}`, p]));
  const learnerNames = new Map(
    roster.filter((p) => p.kind === "learner").map((p) => [p.refId, p.name]),
  );
  const used = new Map(buses.map((b) => [b.id, 0]));
  for (const [k, pl] of latest.entries()) {
    if (rosterMap.has(k) && used.has(pl.busId)) used.set(pl.busId, (used.get(pl.busId) ?? 0) + 1);
  }
  const placements = [...latest.entries()]
    .filter(([k, pl]) => rosterMap.has(k) && busById.has(pl.busId))
    .map(([k, pl]) => ({
      personKind: pl.personKind,
      personRefId: pl.personRefId,
      name: rosterMap.get(k)!.name,
      busId: pl.busId,
      busLabel: busById.get(pl.busId)!.label,
      groupId: pl.groupId,
      groupLabel: pl.groupId ? (groupById.get(pl.groupId)?.label ?? null) : null,
      effectiveAt: pl.effectiveAt,
    }));
  const placedKeys = new Set(placements.map((p) => `${p.personKind}:${p.personRefId}`));
  const cpNames = new Map(js.checkpoints.map((c) => [c.id, c.name]));
  const pendingLeaderMarks = gs.studentMarks
    .filter(
      (m) =>
        m.tripId === trip.id &&
        m.tripVersion === trip.currentVersion &&
        !gs.confirmedMarkIds.has(m.id) &&
        busById.has(m.busId),
    )
    .map((m) => ({
      id: m.id,
      busId: m.busId,
      busLabel: busById.get(m.busId)!.label,
      checkpointId: m.checkpointId,
      checkpointName: cpNames.get(m.checkpointId) ?? m.checkpointId,
      riderLearnerId: m.riderLearnerId,
      riderName: learnerNames.get(m.riderLearnerId) ?? m.riderLearnerId,
      event: m.event,
      recordedAt: m.recordedAt,
    }));
  return TripGroupsViewSchema.parse({
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    canManage: canManageGroups(viewer, trip),
    buses: buses.map((b) => ({
      id: b.id,
      position: b.position,
      label: b.label,
      seats: b.seats,
      usedSeats: used.get(b.id) ?? 0,
      vehicleId: b.vehicleId,
      studentLeaderLearnerId: b.studentLeaderLearnerId,
      studentLeaderName: b.studentLeaderLearnerId
        ? (learnerNames.get(b.studentLeaderLearnerId) ?? null)
        : null,
      studentLeaderMinAge: b.studentLeaderMinAge,
      studentLeaderActive: b.studentLeaderActive,
    })),
    groups: groups.map((g) => ({
      id: g.id,
      busId: g.busId,
      position: g.position,
      label: g.label,
      staffProfileId: g.staffProfileId,
      staffName: staffName(trip.tenantId, g.staffProfileId),
    })),
    placements,
    unplacedCount: roster.filter((p) => !placedKeys.has(`${p.kind}:${p.refId}`)).length,
    pendingLeaderMarks,
    ownPlacements: [],
  });
}

export function buildFamilyGroupsView(viewer: Viewer, trip: Trip): TripGroupsView {
  if (trip.status === "planning" || !familyTripIds(viewer).has(trip.id)) {
    throw new ApiFailure("not_found");
  }
  const gs = groupsStore();
  const own = ownLearnerIds(viewer);
  // Only the student in person, never a guardian, is pointed to the leader list of their bus.
  const led = new Set(
    gs.buses
      .filter(
        (b) =>
          b.tripId === trip.id &&
          b.tripVersion === trip.currentVersion &&
          b.studentLeaderActive &&
          viewer.permissions.has(LEAD) &&
          mockDb.learners.some(
            (l) => l.id === b.studentLeaderLearnerId && l.personId === viewer.personId,
          ),
      )
      .map((b) => `${b.id}:${b.studentLeaderLearnerId}`),
  );
  const buses = new Map(
    gs.buses
      .filter((b) => b.tripId === trip.id && b.tripVersion === trip.currentVersion)
      .map((b) => [b.id, b.label]),
  );
  const groups = new Map(
    gs.groups
      .filter((g) => g.tripId === trip.id && g.tripVersion === trip.currentVersion)
      .map((g) => [g.id, g.label]),
  );
  const latest = latestPlacements(
    gs.placements.filter(
      (p) =>
        p.tripId === trip.id &&
        p.tripVersion === trip.currentVersion &&
        p.personKind === "learner" &&
        own.has(p.personRefId),
    ),
  );
  const ownPlacements = [...latest.values()]
    .filter((pl) => buses.has(pl.busId))
    .map((pl) => ({
      learnerId: pl.personRefId,
      busLabel: buses.get(pl.busId)!,
      groupLabel: pl.groupId ? (groups.get(pl.groupId) ?? null) : null,
      leaderBusId: led.has(`${pl.busId}:${pl.personRefId}`) ? pl.busId : null,
    }));
  return TripGroupsViewSchema.parse({
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    canManage: false,
    buses: [],
    groups: [],
    placements: [],
    unplacedCount: 0,
    pendingLeaderMarks: [],
    ownPlacements,
  });
}
