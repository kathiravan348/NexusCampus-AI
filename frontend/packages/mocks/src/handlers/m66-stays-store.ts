import {
  TripStaysViewSchema,
  type JourneyParticipant,
  type JourneyPersonKind,
  type RoomChangeReason,
  type RoomOccupantKind,
  type StayCheckKind,
  type Trip,
  type TripStayCheckSummary,
  type TripStaysView,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { tenantRow } from "./m53-writes";
import { activeStaffId, canManageGroups } from "./m66-groups-store";
import {
  isCleared,
  journeyParticipants,
  journeyStore,
  latestClearanceMap,
  latestMarksMap,
  staffName,
  type StoredCheckpoint,
  type StoredClearance,
  type StoredMark,
} from "./m66-journey-store";

export const CHANGE_REASONS: RoomChangeReason[] = [
  "rebalance",
  "supervision",
  "maintenance",
  "family_request",
  "other",
];
export interface StoredStayRoom {
  id: string;
  tripId: string;
  tripVersion: number;
  position: number;
  stayPlace: string;
  label: string;
  beds: number;
  occupantKind: RoomOccupantKind;
}
export interface StoredRoomPlacement {
  id: string;
  tripId: string;
  tripVersion: number;
  personKind: JourneyPersonKind;
  personRefId: string;
  roomId: string;
  fromNight: string;
  changeReason: RoomChangeReason | null;
  recordedAt: string;
  recordedByStaffProfileId: string;
}
export interface StoredNightDuty {
  id: string;
  tripId: string;
  tripVersion: number;
  night: string;
  position: number;
  staffProfileId: string;
}
const stores = new WeakMap<
  object,
  { rooms: StoredStayRoom[]; placements: StoredRoomPlacement[]; duties: StoredNightDuty[] }
>();
export function staysStore() {
  let s = stores.get(mockDb.trips);
  if (!s) {
    s = { rooms: [], placements: [], duties: [] };
    stores.set(mockDb.trips, s);
  }
  return s;
}

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  return dt.toISOString().slice(0, 10);
}

export function tripLocalNights(trip: Trip): { nights: string[]; timeZone: string } {
  const version = ofTenant(mockDb.tripVersions, trip.tenantId).find(
    (v) => v.tripId === trip.id && v.version === trip.currentVersion,
  );
  if (!version || !version.overnight) throw new ApiFailure("conflict");
  const campus = tenantRow(mockDb.campuses, trip.tenantId, trip.campusId);
  const inst = tenantRow(mockDb.institutions, trip.tenantId, campus.institutionId);
  const start = tenantDate(trip.tenantId, new Date(version.departsAt));
  const end = tenantDate(trip.tenantId, new Date(version.returnsAt));
  const nights: string[] = [];
  for (let cur = start; cur < end; cur = addDays(cur, 1)) nights.push(cur);
  if (nights.length === 0) throw new ApiFailure("conflict");
  return { nights, timeZone: inst.locale.timeZone };
}

export function placementsForNight(rows: StoredRoomPlacement[], night: string) {
  const sorted = [...rows]
    .filter((r) => r.fromNight <= night)
    .sort(
      (a, b) =>
        a.fromNight.localeCompare(b.fromNight) ||
        Date.parse(a.recordedAt) - Date.parse(b.recordedAt) ||
        a.id.localeCompare(b.id),
    );
  const map = new Map<string, StoredRoomPlacement>();
  for (const r of sorted) map.set(`${r.personKind}:${r.personRefId}`, r);
  return map;
}

export function requireNightCheckActor(
  viewer: Viewer,
  trip: Trip,
  cp: StoredCheckpoint,
  staffId: string,
): void {
  if (cp.kind !== "night_check" && cp.kind !== "morning_check") return;
  const campus = tenantRow(mockDb.campuses, viewer.tenantId, trip.campusId);
  if (
    allowedAt(viewer, "m66.trips.manage", campus.institutionId, campus.id) ||
    staffId === trip.leaderStaffProfileId
  ) {
    return;
  }
  if (!cp.stayNight) throw new ApiFailure("forbidden");
  const onDuty = staysStore().duties.some(
    (d) =>
      d.tripId === trip.id &&
      d.tripVersion === trip.currentVersion &&
      d.night === cp.stayNight &&
      d.staffProfileId === staffId,
  );
  if (!onDuty) throw new ApiFailure("forbidden");
}

function checkSummary(
  cp: StoredCheckpoint | undefined,
  rooms: StoredStayRoom[],
  roster: JourneyParticipant[],
  nightMap: Map<string, StoredRoomPlacement>,
  marksMap: Map<string, StoredMark>,
  clMap: Map<string, StoredClearance>,
): TripStayCheckSummary | null {
  if (!cp) return null;
  const confirmedAll = roster.filter(
    (p) => marksMap.get(`${cp.id}:${p.kind}:${p.refId}`)?.status === "present",
  ).length;
  const placedKeys = new Set<string>();
  const roomCounts = rooms.map((r) => {
    const members = roster.filter((p) => nightMap.get(`${p.kind}:${p.refId}`)?.roomId === r.id);
    for (const p of members) placedKeys.add(`${p.kind}:${p.refId}`);
    const confirmed = members.filter(
      (p) => marksMap.get(`${cp.id}:${p.kind}:${p.refId}`)?.status === "present",
    ).length;
    return {
      roomId: r.id,
      stayPlace: r.stayPlace,
      label: r.label,
      occupantKind: r.occupantKind,
      expectedCount: members.length,
      confirmedCount: confirmed,
      missingCount: members.length - confirmed,
    };
  });
  const unassigned = roster.filter((p) => !placedKeys.has(`${p.kind}:${p.refId}`));
  const unassignedConfirmed = unassigned.filter(
    (p) => marksMap.get(`${cp.id}:${p.kind}:${p.refId}`)?.status === "present",
  ).length;
  return {
    checkpointId: cp.id,
    kind: cp.kind as StayCheckKind,
    expectedCount: roster.length,
    confirmedCount: confirmedAll,
    missingCount: roster.length - confirmedAll,
    cleared: isCleared(roster, cp.id, marksMap, clMap.get(cp.id)),
    roomCounts,
    unassignedExpected: unassigned.length,
    unassignedConfirmed,
  };
}

export function buildStaysView(viewer: Viewer, trip: Trip): TripStaysView {
  const { nights, timeZone } = tripLocalNights(trip);
  const ss = staysStore();
  const js = journeyStore();
  const rooms = ss.rooms
    .filter((r) => r.tripId === trip.id && r.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
  const placements = ss.placements.filter(
    (p) => p.tripId === trip.id && p.tripVersion === trip.currentVersion,
  );
  const duties = ss.duties
    .filter((d) => d.tripId === trip.id && d.tripVersion === trip.currentVersion)
    .sort((a, b) => a.night.localeCompare(b.night) || a.position - b.position);
  const cps = js.checkpoints.filter(
    (c) =>
      c.tripId === trip.id &&
      c.tripVersion === trip.currentVersion &&
      (c.kind === "night_check" || c.kind === "morning_check"),
  );
  const cpIds = new Set(cps.map((c) => c.id));
  const marksMap = latestMarksMap(js.marks.filter((m) => cpIds.has(m.checkpointId)));
  const clMap = latestClearanceMap(js.clearances.filter((c) => cpIds.has(c.checkpointId)));
  const cpByKey = new Map(cps.map((c) => [`${c.stayNight}:${c.kind}`, c]));
  const roster = journeyParticipants(trip);
  const campus = tenantRow(mockDb.campuses, viewer.tenantId, trip.campusId);
  const sid = activeStaffId(viewer);
  const isManager =
    sid !== undefined && allowedAt(viewer, "m66.trips.manage", campus.institutionId, campus.id);
  const isLeader = sid !== undefined && sid === trip.leaderStaffProfileId;
  const nightsWithoutDuty: string[] = [];
  let uncheckedCount = 0;

  const outNights = nights.map((night) => {
    const nightDuties = duties.filter((d) => d.night === night);
    const dutySet = new Set(nightDuties.map((d) => d.staffProfileId));
    if (nightDuties.length === 0) nightsWithoutDuty.push(night);
    const nightMap = placementsForNight(placements, night);
    const assignedLearners = new Set<string>();
    const nightRooms = rooms.map((r) => {
      const occupants = roster
        .filter((p) => nightMap.get(`${p.kind}:${p.refId}`)?.roomId === r.id)
        .map((p) => {
          if (p.kind === "learner") assignedLearners.add(p.refId);
          return { personKind: p.kind, personRefId: p.refId, name: p.name };
        });
      return {
        roomId: r.id,
        stayPlace: r.stayPlace,
        label: r.label,
        beds: r.beds,
        occupantKind: r.occupantKind,
        occupants,
      };
    });
    const unassignedLearners = roster
      .filter((p) => p.kind === "learner" && !assignedLearners.has(p.refId))
      .map((p) => ({ learnerId: p.refId, name: p.name }));
    const nc = checkSummary(
      cpByKey.get(`${night}:night_check`),
      rooms,
      roster,
      nightMap,
      marksMap,
      clMap,
    );
    const mc = checkSummary(
      cpByKey.get(`${night}:morning_check`),
      rooms,
      roster,
      nightMap,
      marksMap,
      clMap,
    );
    if (!nc || !nc.cleared) uncheckedCount += 1;
    if (!mc || !mc.cleared) uncheckedCount += 1;
    const canCheck =
      isManager ||
      isLeader ||
      (sid !== undefined &&
        dutySet.has(sid) &&
        allowedAt(viewer, "m66.rollcall.record", campus.institutionId, campus.id));
    return {
      night,
      dutyStaff: nightDuties.map((d) => ({
        staffProfileId: d.staffProfileId,
        name: staffName(trip.tenantId, d.staffProfileId),
      })),
      hasDuty: nightDuties.length > 0,
      canCheck,
      rooms: nightRooms,
      unassignedLearners,
      nightCheck: nc,
      morningCheck: mc,
    };
  });

  return TripStaysViewSchema.parse({
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    overnight: true,
    timeZone,
    canManage: canManageGroups(viewer, trip),
    rooms: rooms.map((r) => ({
      id: r.id,
      position: r.position,
      stayPlace: r.stayPlace,
      label: r.label,
      beds: r.beds,
      occupantKind: r.occupantKind,
    })),
    nights: outNights,
    nightsWithoutDuty,
    uncheckedCount,
    changeReasons: CHANGE_REASONS,
  });
}
