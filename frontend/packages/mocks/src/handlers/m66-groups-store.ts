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

/** True while one of these buses is between its own departure count/clearance and its next count. */
export function busesInTransit(trip: Trip, busIds: ReadonlySet<string>): boolean {
  const js = journeyStore();
  const current = (row: { tripId: string; tripVersion: number }) =>
    row.tripId === trip.id && row.tripVersion === trip.currentVersion;
  const cps = js.checkpoints
    .filter((c) => current(c) && !c.kind.endsWith("_check"))
    .sort((a, b) => b.position - a.position);
  const marks = js.marks.filter(current);
  const marksMap = latestMarksMap(marks);
  const clMap = latestClearanceMap(js.clearances.filter(current));
  const latest = latestPlacements(groupsStore().placements.filter(current));
  const roster = journeyParticipants(trip);
  const onBoard = new Set(roster.map((p) => latest.get(`${p.kind}:${p.refId}`)?.busId));
  return [...busIds].some((busId) => {
    // An empty bus has no count of its own, so it follows the trip.
    const started = new Set(
      marks
        .filter(
          (m) =>
            !onBoard.has(busId) ||
            (m.busId ?? latest.get(`${m.personKind}:${m.personRefId}`)?.busId) === busId,
        )
        .map((m) => m.checkpointId),
    );
    const cp = cps.find((c) => started.has(c.id) || clMap.has(c.id));
    return (
      cp !== undefined &&
      (isCleared(roster, cp.id, marksMap, clMap.get(cp.id)) ||
        (cp.kind === "departure" && started.has(cp.id)))
    );
  });
}

export function checkpointBreakdowns(
  trip: Trip,
  roster: JourneyParticipant[],
  marksMap: Map<string, StoredMark>,
  cpId: string,
  cutoff: string | null,
  stayCheck = false,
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
  // Night and morning checks are counted by room, never by bus.
  if (buses.length === 0 || stayCheck) {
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
    const mark = marksMap.get(`${cpId}:${p.kind}:${p.refId}`);
    // A person already counted here stays on the bus they were counted on, whatever moves come later.
    const busId = mark?.busId ?? pl?.busId;
    const bus = busId ? busById.get(busId) : undefined;
    if (bus) {
      const groupId =
        (mark?.busId ? mark.groupId : null) ?? (pl?.busId === bus.id ? pl.groupId : null);
      const g = groupId ? groupById.get(groupId) : undefined;
      assign.set(`${p.kind}:${p.refId}`, {
        busId: bus.id,
        busLabel: bus.label,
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
