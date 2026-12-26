import {
  JourneyViewSchema,
  type JourneyCheckpointKind,
  type JourneyMarkStatus,
  type JourneyParticipant,
  type JourneyPersonKind,
  type JourneyPersonRef,
  type JourneyView,
  type Trip,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { checkpointBreakdowns } from "./m66-groups-store";
import { expectedAtCheckpoint } from "./m66-movements-store";
import { mockBusesReadyForDeparture } from "./m66-travel-store";
import { allowedAt } from "./m02Granting";
import { activeProfile, tenantRow } from "./m53-writes";

const READ = "m66.trips.read";
const MANAGE = "m66.trips.manage";
const RECORD = "m66.rollcall.record";

export interface StoredCheckpoint {
  id: string;
  tripId: string;
  tripVersion: number;
  position: number;
  kind: JourneyCheckpointKind;
  name: string;
  place: string;
  plannedAt: string | null;
  stayNight?: string | null;
}
export interface StoredHelper {
  id: string;
  tripId: string;
  tripVersion: number;
  position: number;
  name: string;
  roleLabel: string;
}
export interface StoredMark {
  id: string;
  tenantId: string;
  tripId: string;
  tripVersion: number;
  checkpointId: string;
  personKind: JourneyPersonKind;
  personRefId: string;
  status: JourneyMarkStatus;
  recordedAt: string;
  recordedByStaffProfileId: string;
  clientId: string;
  deviceId: string;
  busId?: string | null;
  groupId?: string | null;
}
export interface StoredClearance {
  id: string;
  tenantId: string;
  tripId: string;
  tripVersion: number;
  checkpointId: string;
  clearedByStaffProfileId: string;
  clearedAt: string;
  exceptedPeople: JourneyPersonRef[];
  reason: string | null;
  clientId: string;
  deviceId: string;
}
export interface JourneyStore {
  checkpoints: StoredCheckpoint[];
  helpers: StoredHelper[];
  marks: StoredMark[];
  clearances: StoredClearance[];
}

const stores = new WeakMap<object, JourneyStore>();
export function journeyStore(): JourneyStore {
  let s = stores.get(mockDb.trips);
  if (!s) {
    s = { checkpoints: [], helpers: [], marks: [], clearances: [] };
    stores.set(mockDb.trips, s);
  }
  return s;
}

function activeStaffId(viewer: Viewer): string | undefined {
  const today = tenantDate(viewer.tenantId);
  return mockDb.roleProfiles.find(
    (p) =>
      p.personId === viewer.personId &&
      p.kind === "staff" &&
      activeProfile(viewer.tenantId, today, p),
  )?.id;
}

function personName(tenantId: string, personId: string): string {
  const p = ofTenant(mockDb.people, tenantId).find((row) => row.id === personId);
  return p ? p.preferredName || p.legalName : personId;
}

export function staffName(tenantId: string, staffProfileId: string): string {
  const rp = ofTenant(mockDb.roleProfiles, tenantId).find((row) => row.id === staffProfileId);
  return rp ? personName(tenantId, rp.personId) : staffProfileId;
}

export function scopedJourneyTrip(
  viewer: Viewer,
  tripId: string | undefined,
  opts: { manage?: boolean; record?: boolean } = {},
) {
  const trip = tenantRow(mockDb.trips, viewer.tenantId, tripId);
  const campus = tenantRow(mockDb.campuses, viewer.tenantId, trip.campusId);
  const staffId = activeStaffId(viewer);
  const canManage = allowedAt(viewer, MANAGE, campus.institutionId, campus.id);
  const isStaff =
    staffId !== undefined &&
    (trip.leaderStaffProfileId === staffId || trip.staffStaffProfileIds.includes(staffId));
  if (opts.manage) {
    if (!canManage) throw new ApiFailure("not_found");
    return { trip, campus, staffId, canManage, isStaff };
  }
  const right = opts.record ? RECORD : READ;
  if (!canManage && !(isStaff && allowedAt(viewer, right, campus.institutionId, campus.id))) {
    throw new ApiFailure("not_found");
  }
  return { trip, campus, staffId, canManage, isStaff };
}

export function journeyParticipants(trip: Trip): JourneyParticipant[] {
  const s = journeyStore();
  const out: JourneyParticipant[] = [];
  for (const lid of trip.learnerIds) {
    const learner = ofTenant(mockDb.learners, trip.tenantId).find((l) => l.id === lid);
    out.push({
      kind: "learner",
      refId: lid,
      name: learner ? personName(trip.tenantId, learner.personId) : lid,
      roleLabel: null,
    });
  }
  for (const sid of [trip.leaderStaffProfileId, ...trip.staffStaffProfileIds]) {
    out.push({
      kind: "staff",
      refId: sid,
      name: staffName(trip.tenantId, sid),
      roleLabel: null,
    });
  }
  for (const h of s.helpers
    .filter((row) => row.tripId === trip.id && row.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position)) {
    out.push({ kind: "helper", refId: h.id, name: h.name, roleLabel: h.roleLabel });
  }
  return out;
}

export function latestMarksMap(marks: StoredMark[]) {
  const sorted = [...marks].sort(
    (a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt) || a.id.localeCompare(b.id),
  );
  const map = new Map<string, StoredMark>();
  for (const m of sorted) map.set(`${m.checkpointId}:${m.personKind}:${m.personRefId}`, m);
  return map;
}

export function latestClearanceMap(clearances: StoredClearance[]) {
  const sorted = [...clearances].sort(
    (a, b) => Date.parse(a.clearedAt) - Date.parse(b.clearedAt) || a.id.localeCompare(b.id),
  );
  const map = new Map<string, StoredClearance>();
  for (const c of sorted) map.set(c.checkpointId, c);
  return map;
}

export function isCleared(
  roster: JourneyParticipant[],
  checkpointId: string,
  marks: Map<string, StoredMark>,
  cl: StoredClearance | undefined,
): boolean {
  if (!cl) return false;
  const excepted = new Set(cl.exceptedPeople.map((p) => `${p.kind}:${p.refId}`));
  return roster.every((p) => {
    const key = `${p.kind}:${p.refId}`;
    return marks.get(`${checkpointId}:${key}`)?.status === "present" || excepted.has(key);
  });
}

export function buildJourneyView(viewer: Viewer, trip: Trip): JourneyView {
  const s = journeyStore();
  const campus = tenantRow(mockDb.campuses, viewer.tenantId, trip.campusId);
  const staffId = activeStaffId(viewer);
  const canManage =
    allowedAt(viewer, MANAGE, campus.institutionId, campus.id) && staffId !== undefined;
  const isStaff =
    staffId !== undefined &&
    (trip.leaderStaffProfileId === staffId || trip.staffStaffProfileIds.includes(staffId));
  const roster = journeyParticipants(trip);
  const cps = s.checkpoints
    .filter((c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
  const marks = s.marks.filter(
    (m) => m.tripId === trip.id && m.tripVersion === trip.currentVersion,
  );
  const clearances = s.clearances.filter(
    (c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion,
  );
  const marksMap = latestMarksMap(marks);
  const clearanceMap = latestClearanceMap(clearances);
  return JourneyViewSchema.parse({
    tripId: trip.id,
    tripTitle: trip.title,
    tripStatus: trip.status,
    tripVersion: trip.currentVersion,
    leaderStaffProfileId: trip.leaderStaffProfileId,
    canPlan: canManage,
    canRecord: canManage || (isStaff && allowedAt(viewer, RECORD, campus.institutionId, campus.id)),
    isLeader: staffId !== undefined && staffId === trip.leaderStaffProfileId,
    planLocked:
      ["running", "completed", "cancelled"].includes(trip.status) ||
      marks.length > 0 ||
      clearances.length > 0,
    participants: roster,
    checkpoints: cps.map((cp) => {
      const cl = clearanceMap.get(cp.id);
      const cpRoster = expectedAtCheckpoint(trip, roster, cps, cp, marksMap, cl);
      const cpCleared = isCleared(cpRoster, cp.id, marksMap, cl);
      const { assign, busCounts, groupCounts, unplacedCount } = checkpointBreakdowns(
        trip,
        cpRoster,
        marksMap,
        cp.id,
        cpCleared && cl ? cl.clearedAt : null,
        cp.kind.endsWith("_check"),
      );
      const people = cpRoster.map((p) => {
        const m = marksMap.get(`${cp.id}:${p.kind}:${p.refId}`);
        const placed = assign.get(`${p.kind}:${p.refId}`);
        return {
          kind: p.kind,
          refId: p.refId,
          name: p.name,
          roleLabel: p.roleLabel,
          status: m ? m.status : ("unmarked" as const),
          recordedAt: m ? m.recordedAt : null,
          recordedByStaffProfileId: m ? m.recordedByStaffProfileId : null,
          recordedByName: m ? staffName(trip.tenantId, m.recordedByStaffProfileId) : null,
          busId: placed?.busId ?? null,
          busLabel: placed?.busLabel ?? null,
          groupId: placed?.groupId ?? null,
          groupLabel: placed?.groupLabel ?? null,
        };
      });
      const confirmed = people.filter((p) => p.status === "present").length;
      return {
        id: cp.id,
        position: cp.position,
        kind: cp.kind,
        name: cp.name,
        place: cp.place,
        plannedAt: cp.plannedAt,
        stayNight: cp.stayNight ?? null,
        expectedCount: cpRoster.length,
        confirmedCount: confirmed,
        missingCount: cpRoster.length - confirmed,
        people,
        cleared: cpCleared,
        clearance: cl
          ? {
              id: cl.id,
              clearedAt: cl.clearedAt,
              clearedByStaffProfileId: cl.clearedByStaffProfileId,
              clearedByName: staffName(trip.tenantId, cl.clearedByStaffProfileId),
              exceptedPeople: cl.exceptedPeople,
              hasReason: cl.reason !== null,
            }
          : null,
        busCounts,
        groupCounts,
        unplacedCount,
      };
    }),
  });
}

export function departureCleared(trip: Trip): boolean {
  const s = journeyStore();
  const allCps = s.checkpoints
    .filter((c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
  const departures = allCps.filter((c) => c.kind === "departure");
  // Fail closed: a version without a planned departure count has not been counted.
  if (departures.length === 0 || !mockBusesReadyForDeparture(trip)) return false;
  const roster = journeyParticipants(trip);
  const ids = new Set(departures.map((d) => d.id));
  const marksMap = latestMarksMap(s.marks.filter((m) => ids.has(m.checkpointId)));
  const clMap = latestClearanceMap(s.clearances.filter((c) => ids.has(c.checkpointId)));
  return departures.every((cp) => {
    const cpRoster = expectedAtCheckpoint(trip, roster, allCps, cp, marksMap, clMap.get(cp.id));
    return isCleared(cpRoster, cp.id, marksMap, clMap.get(cp.id));
  });
}
