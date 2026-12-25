import type {
  JourneyBusCount,
  JourneyGroupCount,
  JourneyParticipant,
  JourneyPersonKind,
  JourneyUnplacedCount,
  StudentLeaderEvent,
  Trip,
} from "@nexus/contracts";
import { tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { activeProfile, tenantRow } from "./m53-writes";
import {
  isCleared,
  journeyParticipants,
  journeyStore,
  latestClearanceMap,
  latestMarksMap,
  staffName,
  type StoredMark,
} from "./m66-journey-store";

export const LEAD = "m52.leader.mark";
const MANAGE = "m66.trips.manage";
const RECORD = "m66.rollcall.record";

export interface StoredBus {
  id: string;
  tripId: string;
  tripVersion: number;
  position: number;
  label: string;
  seats: number;
  vehicleId: string | null;
  studentLeaderLearnerId: string | null;
  studentLeaderMinAge: number | null;
  studentLeaderActive: boolean;
}
export interface StoredGroup {
  id: string;
  tripId: string;
  tripVersion: number;
  busId: string;
  position: number;
  label: string;
  staffProfileId: string;
}
export interface StoredPlacement {
  id: string;
  tripId: string;
  tripVersion: number;
  personKind: JourneyPersonKind;
  personRefId: string;
  busId: string;
  groupId: string | null;
  effectiveAt: string;
  recordedByStaffProfileId: string;
}
export interface StoredStudentMark {
  id: string;
  tenantId: string;
  tripId: string;
  tripVersion: number;
  busId: string;
  checkpointId: string;
  leaderLearnerId: string;
  riderLearnerId: string;
  event: StudentLeaderEvent;
  recordedAt: string;
  clientId: string;
}
export interface GroupsStore {
  buses: StoredBus[];
  groups: StoredGroup[];
  placements: StoredPlacement[];
  studentMarks: StoredStudentMark[];
  confirmedMarkIds: Set<string>;
}
const stores = new WeakMap<object, GroupsStore>();
export function groupsStore(): GroupsStore {
  let s = stores.get(mockDb.trips);
  if (!s) {
    s = { buses: [], groups: [], placements: [], studentMarks: [], confirmedMarkIds: new Set() };
    stores.set(mockDb.trips, s);
  }
  return s;
}

export function activeStaffId(viewer: Viewer): string | undefined {
  const today = tenantDate(viewer.tenantId);
  return mockDb.roleProfiles.find(
    (p) =>
      p.personId === viewer.personId &&
      p.kind === "staff" &&
      activeProfile(viewer.tenantId, today, p),
  )?.id;
}

export function canManageGroups(viewer: Viewer, trip: Trip): boolean {
  const campus = tenantRow(mockDb.campuses, viewer.tenantId, trip.campusId);
  const sid = activeStaffId(viewer);
  if (!sid) return false;
  return (
    allowedAt(viewer, MANAGE, campus.institutionId, campus.id) ||
    (sid === trip.leaderStaffProfileId &&
      allowedAt(viewer, RECORD, campus.institutionId, campus.id))
  );
}

export function latestPlacements(rows: StoredPlacement[], beforeIso?: string | null) {
  const sorted = [...rows].sort(
    (a, b) => Date.parse(a.effectiveAt) - Date.parse(b.effectiveAt) || a.id.localeCompare(b.id),
  );
  const map = new Map<string, StoredPlacement>();
  const cutoff = beforeIso ? Date.parse(beforeIso) : null;
  for (const r of sorted) {
    if (cutoff !== null && Date.parse(r.effectiveAt) > cutoff) continue;
    map.set(`${r.personKind}:${r.personRefId}`, r);
  }
  return map;
}

export function busStaffIds(trip: Trip, busId: string): Set<string> {
  const gs = groupsStore();
  const out = new Set<string>();
  for (const g of gs.groups) {
    if (g.tripId === trip.id && g.tripVersion === trip.currentVersion && g.busId === busId) {
      out.add(g.staffProfileId);
    }
  }
  const latest = latestPlacements(
    gs.placements.filter((p) => p.tripId === trip.id && p.tripVersion === trip.currentVersion),
  );
  for (const pl of latest.values()) {
    if (pl.personKind === "staff" && pl.busId === busId) out.add(pl.personRefId);
  }
  return out;
}

export function busInTransit(trip: Trip): boolean {
  const js = journeyStore();
  const cps = js.checkpoints
    .filter((c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
  if (cps.length === 0) return false;
  const marks = js.marks.filter(
    (m) => m.tripId === trip.id && m.tripVersion === trip.currentVersion,
  );
  const clearances = js.clearances.filter(
    (c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion,
  );
  const marksByCp = new Set(marks.map((m) => m.checkpointId));
  const clMap = latestClearanceMap(clearances);
  let latestIdx = -1;
  cps.forEach((cp, i) => {
    if (marksByCp.has(cp.id) || clMap.has(cp.id)) latestIdx = i;
  });
  if (latestIdx < 0) return false;
  const active = cps[latestIdx]!;
  if (
    isCleared(journeyParticipants(trip), active.id, latestMarksMap(marks), clMap.get(active.id))
  ) {
    return true;
  }
  return active.kind === "departure" && marksByCp.has(active.id);
}

export function checkpointBreakdowns(
  trip: Trip,
  roster: JourneyParticipant[],
  marksMap: Map<string, StoredMark>,
  cpId: string,
  cutoff: string | null,
): {
  assign: Map<
    string,
    { busId: string; busLabel: string; groupId: string | null; groupLabel: string | null }
  >;
  busCounts: JourneyBusCount[];
  groupCounts: JourneyGroupCount[];
  unplacedCount: JourneyUnplacedCount | null;
} {
  const gs = groupsStore();
  const buses = gs.buses
    .filter((b) => b.tripId === trip.id && b.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
  if (buses.length === 0) {
    return { assign: new Map(), busCounts: [], groupCounts: [], unplacedCount: null };
  }
  const groups = gs.groups
    .filter((g) => g.tripId === trip.id && g.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
  const latest = latestPlacements(
    gs.placements.filter((p) => p.tripId === trip.id && p.tripVersion === trip.currentVersion),
    cutoff,
  );
  const busById = new Map(buses.map((b) => [b.id, b]));
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const assign = new Map<
    string,
    { busId: string; busLabel: string; groupId: string | null; groupLabel: string | null }
  >();
  for (const p of roster) {
    const pl = latest.get(`${p.kind}:${p.refId}`);
    if (pl && busById.has(pl.busId)) {
      const g = pl.groupId ? groupById.get(pl.groupId) : undefined;
      assign.set(`${p.kind}:${p.refId}`, {
        busId: pl.busId,
        busLabel: busById.get(pl.busId)!.label,
        groupId: g ? g.id : null,
        groupLabel: g ? g.label : null,
      });
    }
  }
  const count = (members: JourneyParticipant[]) => {
    const confirmed = members.filter(
      (p) => marksMap.get(`${cpId}:${p.kind}:${p.refId}`)?.status === "present",
    ).length;
    return {
      expectedCount: members.length,
      confirmedCount: confirmed,
      missingCount: members.length - confirmed,
    };
  };
  const busCounts = buses.map((b) => ({
    busId: b.id,
    label: b.label,
    ...count(roster.filter((p) => assign.get(`${p.kind}:${p.refId}`)?.busId === b.id)),
  }));
  const groupCounts = groups.map((g) => ({
    groupId: g.id,
    busId: g.busId,
    label: g.label,
    staffName: staffName(trip.tenantId, g.staffProfileId),
    ...count(roster.filter((p) => assign.get(`${p.kind}:${p.refId}`)?.groupId === g.id)),
  }));
  const unplacedCount = count(roster.filter((p) => !assign.has(`${p.kind}:${p.refId}`)));
  return { assign, busCounts, groupCounts, unplacedCount };
}
