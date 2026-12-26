import {
  TripMovementsViewSchema,
  type HandoverCollectorKind,
  type HandoverVerification,
  type JourneyMarkInput,
  type JourneyParticipant,
  type JourneyPersonKind,
  type MissingActionKind,
  type MovementKind,
  type Trip,
  type TripMovementsView,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { canManageGroups } from "./m66-groups-store";
import {
  journeyParticipants,
  journeyStore,
  staffName,
  type StoredCheckpoint,
  type StoredClearance,
  type StoredMark,
} from "./m66-journey-store";
import { tenantRow } from "./m53-writes";
import { newId } from "./write";

const RECORD = "m66.rollcall.record";
const DEFAULT_ALERT_MINUTES = 15;
const MISSING_STEPS = [
  "recount_immediate_area",
  "assign_family_caller",
  "notify_campus_lead",
  "escalate_after_timer",
] as const;

export interface StoredMovement {
  id: string;
  tenantId: string;
  tripId: string;
  tripVersion: number;
  checkpointId: string;
  personKind: JourneyPersonKind;
  personRefId: string;
  kind: MovementKind;
  collectorKind: HandoverCollectorKind | null;
  collectorRefId: string | null;
  verification: HandoverVerification | null;
  accompanyingStaffProfileId: string | null;
  recordedAt: string;
  recordedByStaffProfileId: string;
  clientId: string;
  deviceId: string | null;
}

export interface StoredMissingCase {
  id: string;
  tenantId: string;
  tripId: string;
  tripVersion: number;
  checkpointId: string;
  personKind: JourneyPersonKind;
  personRefId: string;
  openedAt: string;
  openedByStaffProfileId: string;
  lastConfirmedCheckpointId: string | null;
  lastConfirmedAt: string | null;
  lastConfirmedByStaffProfileId: string | null;
  clientId: string;
  deviceId: string | null;
}

export interface StoredMissingAction {
  id: string;
  tenantId: string;
  caseId: string;
  kind: MissingActionKind | "emergency_linked";
  actorStaffProfileId: string;
  at: string;
  checkpointId: string | null;
  emergencyEventId: string | null;
  clientId: string;
  deviceId: string | null;
}

export interface MovementsStore {
  settings: Map<string, number>;
  movements: StoredMovement[];
  cases: StoredMissingCase[];
  actions: StoredMissingAction[];
}

const stores = new WeakMap<object, MovementsStore>();
export function movementsStore(): MovementsStore {
  let s = stores.get(mockDb.trips);
  if (!s) {
    s = { settings: new Map(), movements: [], cases: [], actions: [] };
    stores.set(mockDb.trips, s);
  }
  return s;
}

const normNames = (...values: (string | null | undefined)[]) =>
  new Set(values.map((v) => v?.trim().toLowerCase() ?? "").filter(Boolean));

function hasGateRestriction(tenantId: string, learnerId: string, names: Set<string>, day: string) {
  if (names.size === 0) return false;
  return ofTenant(mockDb.gateRestrictions, tenantId).some((r) => {
    if (r.activeFrom > day || (r.activeTo !== null && r.activeTo < day)) return false;
    const applies =
      ((r.kind === "custody_limit" || r.kind === "pickup_blocked") && r.learnerId === learnerId) ||
      r.kind === "deny_entry";
    return applies && names.has(r.subjectName.trim().toLowerCase());
  });
}

export function m85Enabled(tenantId: string): boolean {
  return mockDb.entitlements.some(
    (e) => e.tenantId === tenantId && e.moduleId === "M85" && e.enabled,
  );
}

export function verifyMockCollector(
  tenantId: string,
  learnerId: string,
  collectorKind: "guardian" | "authorised_person",
  collectorRefId: string,
  at: string,
  /** A pickup right that has ended since is fine; a court or gate restriction is not. */
  restrictionsOnly = false,
): void {
  const learner = ofTenant(mockDb.learners, tenantId).find((l) => l.id === learnerId);
  if (!learner)
    throw new ApiFailure("invalid_request", [{ path: "learnerId", message: "Invalid field" }]);
  const day = at.slice(0, 10);
  if (collectorKind === "guardian") {
    const rels = ofTenant(mockDb.guardianRelationships, tenantId).filter(
      (r) =>
        r.learnerPersonId === learner.personId &&
        r.guardianPersonId === collectorRefId &&
        r.effectiveFrom <= day &&
        (r.effectiveTo === null || r.effectiveTo >= day),
    );
    if (!restrictionsOnly && !rels.some((r) => r.pickupRight === "allowed")) {
      throw new ApiFailure("invalid_request", [
        { path: "collectorRefId", message: "Invalid field" },
      ]);
    }
    if (rels.some((r) => r.pickupRight === "court_restricted")) {
      throw new ApiFailure("invalid_request", [
        { path: "collectorRefId", message: "Invalid field" },
      ]);
    }
    const person = ofTenant(mockDb.people, tenantId).find((p) => p.id === collectorRefId);
    if (
      hasGateRestriction(
        tenantId,
        learner.id,
        normNames(person?.legalName, person?.preferredName),
        day,
      )
    ) {
      throw new ApiFailure("invalid_request", [
        { path: "collectorRefId", message: "Invalid field" },
      ]);
    }
    return;
  }
  const pickup = ofTenant(mockDb.authorisedPickups, tenantId).find(
    (p) =>
      p.id === collectorRefId &&
      p.learnerPersonId === learner.personId &&
      (restrictionsOnly || (p.validFrom <= day && (p.validTo === null || p.validTo >= day))),
  );
  if (!pickup)
    throw new ApiFailure("invalid_request", [{ path: "collectorRefId", message: "Invalid field" }]);
  const names = normNames(pickup.name);
  if (hasGateRestriction(tenantId, learner.id, names, day)) {
    throw new ApiFailure("invalid_request", [{ path: "collectorRefId", message: "Invalid field" }]);
  }
  const restricted = ofTenant(mockDb.guardianRelationships, tenantId).filter(
    (r) =>
      r.learnerPersonId === learner.personId &&
      r.pickupRight === "court_restricted" &&
      r.effectiveFrom <= day &&
      (r.effectiveTo === null || r.effectiveTo >= day),
  );
  for (const r of restricted) {
    const p = ofTenant(mockDb.people, tenantId).find((row) => row.id === r.guardianPersonId);
    if (!p) continue;
    const pNames = normNames(p.legalName, p.preferredName);
    if ([...names].some((n) => pNames.has(n)) || (p.phone && p.phone === pickup.phone)) {
      throw new ApiFailure("invalid_request", [
        { path: "collectorRefId", message: "Invalid field" },
      ]);
    }
  }
}

export function expectedAtCheckpoint(
  trip: Trip,
  roster: JourneyParticipant[],
  checkpoints: StoredCheckpoint[],
  cp: StoredCheckpoint,
  marksMap: Map<string, StoredMark>,
  clearance: StoredClearance | undefined,
  asOf?: string,
): JourneyParticipant[] {
  const moves = movementsStore().movements.filter(
    (m) => m.tripId === trip.id && m.tripVersion === trip.currentVersion,
  );
  if (moves.length === 0) return roster;
  const posById = new Map(checkpoints.map((c) => [c.id, c.position]));
  const cutoff = clearance ? Date.parse(clearance.clearedAt) : asOf ? Date.parse(asOf) : null;
  return roster.filter((p) => {
    const events: { pos: number; at: number; id: string; cpId: string; kind: MovementKind }[] = [];
    for (const m of moves) {
      const pos = posById.get(m.checkpointId);
      if (pos === undefined || pos > cp.position) continue;
      const at = Date.parse(m.recordedAt);
      if (cutoff !== null && at > cutoff) continue;
      if (m.personKind === p.kind && m.personRefId === p.refId) {
        events.push({ pos, at, id: m.id, cpId: m.checkpointId, kind: m.kind });
      } else if (
        p.kind === "staff" &&
        m.kind === "hospital" &&
        m.accompanyingStaffProfileId === p.refId
      ) {
        events.push({ pos, at, id: m.id, cpId: m.checkpointId, kind: "hospital" });
      }
    }
    events.sort((a, b) => a.pos - b.pos || a.at - b.at || a.id.localeCompare(b.id));
    let expected = true;
    const mark = marksMap.get(`${cp.id}:${p.kind}:${p.refId}`);
    for (const ev of events) {
      if (
        (ev.kind === "handed_over" || ev.kind === "hospital") &&
        ev.cpId === cp.id &&
        mark &&
        Date.parse(mark.recordedAt) < ev.at
      ) {
        continue;
      }
      expected = ev.kind === "joined" || ev.kind === "returned";
    }
    return expected;
  });
}

export function ensureMockMissingCase(
  trip: Trip,
  staffId: string,
  body: JourneyMarkInput,
): StoredMissingCase {
  const ms = movementsStore();
  const byClient = ms.cases.find(
    (c) => c.tenantId === trip.tenantId && c.clientId === body.clientId,
  );
  if (byClient) return byClient;
  // An offline mark made before the case was closed belongs to that case, not to a new one.
  const closedAt = new Map(
    ms.actions
      .filter((a) => a.kind === "closed_found" || a.kind === "closed_emergency")
      .map((a) => [a.caseId, Date.parse(a.at)]),
  );
  const existingOpen = ms.cases.find(
    (c) =>
      c.tripId === trip.id &&
      c.tripVersion === trip.currentVersion &&
      c.personKind === body.personKind &&
      c.personRefId === body.personRefId &&
      Date.parse(body.recordedAt) <= (closedAt.get(c.id) ?? Infinity),
  );
  if (existingOpen) return existingOpen;

  const js = journeyStore();
  const posById = new Map(
    js.checkpoints
      .filter((c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion)
      .map((c) => [c.id, c.position]),
  );
  const present = js.marks
    .filter(
      (m) =>
        m.tripId === trip.id &&
        m.tripVersion === trip.currentVersion &&
        m.personKind === body.personKind &&
        m.personRefId === body.personRefId &&
        m.status === "present" &&
        Date.parse(m.recordedAt) <= Date.parse(body.recordedAt),
    )
    .sort(
      (a, b) =>
        (posById.get(b.checkpointId) ?? -1) - (posById.get(a.checkpointId) ?? -1) ||
        Date.parse(b.recordedAt) - Date.parse(a.recordedAt) ||
        b.id.localeCompare(a.id),
    );
  const last = present[0] ?? null;
  const row: StoredMissingCase = {
    id: newId("trip-missing-case"),
    tenantId: trip.tenantId,
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    checkpointId: body.checkpointId,
    personKind: body.personKind,
    personRefId: body.personRefId,
    openedAt: body.recordedAt,
    openedByStaffProfileId: staffId,
    lastConfirmedCheckpointId: last?.checkpointId ?? null,
    lastConfirmedAt: last?.recordedAt ?? null,
    lastConfirmedByStaffProfileId: last?.recordedByStaffProfileId ?? null,
    clientId: body.clientId,
    deviceId: body.deviceId,
  };
  ms.cases.push(row);
  return row;
}

export function buildMovementsView(
  viewer: Viewer,
  trip: Trip,
  staffId: string | undefined,
): TripMovementsView {
  const ms = movementsStore();
  const js = journeyStore();
  const campus = tenantRow(mockDb.campuses, viewer.tenantId, trip.campusId);
  const cpNames = new Map(
    js.checkpoints
      .filter((c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion)
      .map((c) => [c.id, c.name]),
  );
  const roster = journeyParticipants(trip);
  const rosterNames = new Map(roster.map((p) => [`${p.kind}:${p.refId}`, p.name]));
  const canManage = canManageGroups(viewer, trip);
  const isStaff =
    staffId !== undefined &&
    (trip.leaderStaffProfileId === staffId || trip.staffStaffProfileIds.includes(staffId));
  const m85On = m85Enabled(viewer.tenantId);
  const activeEm = m85On
    ? (ofTenant(mockDb.emergencyEvents, viewer.tenantId).find(
        (e) => e.status === "active" && (e.campusId === null || e.campusId === trip.campusId),
      ) ?? null)
    : null;
  const today = tenantDate(viewer.tenantId);

  const staffIds = [
    trip.leaderStaffProfileId,
    ...trip.staffStaffProfileIds.filter((s) => s !== trip.leaderStaffProfileId),
  ];
  const staffCallList = staffIds.map((sid) => {
    const rp = ofTenant(mockDb.roleProfiles, trip.tenantId).find((r) => r.id === sid);
    const p = rp
      ? ofTenant(mockDb.people, trip.tenantId).find((row) => row.id === rp.personId)
      : undefined;
    return {
      staffProfileId: sid,
      name: staffName(trip.tenantId, sid),
      role: sid === trip.leaderStaffProfileId ? ("leader" as const) : ("staff" as const),
      phone: p?.phone ?? null,
    };
  });

  const learners = trip.learnerIds.map((lid) => {
    const lr = ofTenant(mockDb.learners, trip.tenantId).find((l) => l.id === lid);
    const p = lr
      ? ofTenant(mockDb.people, trip.tenantId).find((row) => row.id === lr.personId)
      : undefined;
    return { learnerId: lid, isMinor: p?.isMinor ?? true };
  });

  const canRecord =
    canManage || (isStaff && allowedAt(viewer, RECORD, campus.institutionId, campus.id));
  const allowedCollectors: TripMovementsView["allowedCollectors"] = [];
  // Names of family collectors go only to a person who may record a handover.
  for (const { learnerId } of canRecord ? learners : []) {
    const lr = ofTenant(mockDb.learners, trip.tenantId).find((l) => l.id === learnerId);
    if (!lr) continue;
    for (const rel of ofTenant(mockDb.guardianRelationships, trip.tenantId)) {
      if (
        rel.learnerPersonId !== lr.personId ||
        rel.pickupRight !== "allowed" ||
        rel.effectiveFrom > today ||
        (rel.effectiveTo !== null && rel.effectiveTo < today)
      )
        continue;
      try {
        verifyMockCollector(
          trip.tenantId,
          learnerId,
          "guardian",
          rel.guardianPersonId,
          `${today}T12:00:00Z`,
        );
        const gp = ofTenant(mockDb.people, trip.tenantId).find(
          (p) => p.id === rel.guardianPersonId,
        );
        if (
          !allowedCollectors.some(
            (c) => c.learnerId === learnerId && c.collectorRefId === rel.guardianPersonId,
          )
        ) {
          allowedCollectors.push({
            learnerId,
            collectorKind: "guardian",
            collectorRefId: rel.guardianPersonId,
            label: gp ? gp.preferredName || gp.legalName : rel.guardianPersonId,
          });
        }
      } catch {
        // Excluded silently — never reveal restriction reason.
      }
    }
    for (const pu of ofTenant(mockDb.authorisedPickups, trip.tenantId)) {
      if (pu.learnerPersonId !== lr.personId) continue;
      try {
        verifyMockCollector(
          trip.tenantId,
          learnerId,
          "authorised_person",
          pu.id,
          `${today}T12:00:00Z`,
        );
        allowedCollectors.push({
          learnerId,
          collectorKind: "authorised_person",
          collectorRefId: pu.id,
          label: `${pu.name} (${pu.relationshipLabel})`,
        });
      } catch {
        // Excluded silently.
      }
    }
  }

  const cases = ms.cases
    .filter((c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion)
    .sort((a, b) => Date.parse(a.openedAt) - Date.parse(b.openedAt) || a.id.localeCompare(b.id));

  return TripMovementsViewSchema.parse({
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    tripStatus: trip.status,
    canManage,
    canRecord,
    isLeader: staffId !== undefined && staffId === trip.leaderStaffProfileId,
    missingAlertMinutes: ms.settings.get(trip.id) ?? DEFAULT_ALERT_MINUTES,
    steps: [...MISSING_STEPS],
    staffCallList,
    canStartEmergency:
      m85On && viewer.permissions.has("m85.emergency.manage") && staffId !== undefined,
    activeEmergencyEventId: activeEm?.id ?? null,
    learners,
    allowedCollectors,
    movements: ms.movements
      .filter((m) => m.tripId === trip.id && m.tripVersion === trip.currentVersion)
      .sort(
        (a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt) || a.id.localeCompare(b.id),
      )
      .map((m) => ({
        id: m.id,
        checkpointId: m.checkpointId,
        checkpointName: cpNames.get(m.checkpointId) ?? m.checkpointId,
        personKind: m.personKind,
        personRefId: m.personRefId,
        personName: rosterNames.get(`${m.personKind}:${m.personRefId}`) ?? m.personRefId,
        kind: m.kind,
        collectorKind: m.collectorKind,
        verification: m.verification,
        accompanyingStaffProfileId: m.accompanyingStaffProfileId,
        accompanyingStaffName: m.accompanyingStaffProfileId
          ? staffName(trip.tenantId, m.accompanyingStaffProfileId)
          : null,
        recordedAt: m.recordedAt,
        recordedByStaffProfileId: m.recordedByStaffProfileId,
        recordedByName: staffName(trip.tenantId, m.recordedByStaffProfileId),
      })),
    missingCases: cases.map((c) => {
      const acts = ms.actions
        .filter((a) => a.caseId === c.id)
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
      const claimed = acts.find((a) => a.kind === "family_call_claimed") ?? null;
      const made = acts.find((a) => a.kind === "family_call_made") ?? null;
      const linked = acts.find((a) => a.kind === "emergency_linked") ?? null;
      const closed =
        acts.find((a) => a.kind === "closed_found" || a.kind === "closed_emergency") ?? null;
      return {
        id: c.id,
        checkpointId: c.checkpointId,
        checkpointName: cpNames.get(c.checkpointId) ?? c.checkpointId,
        personKind: c.personKind,
        personRefId: c.personRefId,
        personName: rosterNames.get(`${c.personKind}:${c.personRefId}`) ?? c.personRefId,
        status:
          closed?.kind === "closed_found"
            ? "found"
            : closed?.kind === "closed_emergency"
              ? "handed_to_emergency"
              : "open",
        openedAt: c.openedAt,
        openedByStaffProfileId: c.openedByStaffProfileId,
        openedByName: staffName(trip.tenantId, c.openedByStaffProfileId),
        lastConfirmedCheckpointId: c.lastConfirmedCheckpointId,
        lastConfirmedCheckpointName: c.lastConfirmedCheckpointId
          ? (cpNames.get(c.lastConfirmedCheckpointId) ?? c.lastConfirmedCheckpointId)
          : null,
        lastConfirmedAt: c.lastConfirmedAt,
        lastConfirmedByName: c.lastConfirmedByStaffProfileId
          ? staffName(trip.tenantId, c.lastConfirmedByStaffProfileId)
          : null,
        familyCallStaffProfileId: claimed?.actorStaffProfileId ?? null,
        familyCallStaffName: claimed ? staffName(trip.tenantId, claimed.actorStaffProfileId) : null,
        familyCallClaimedAt: claimed?.at ?? null,
        familyCallMadeAt: made?.at ?? null,
        emergencyEventId: closed?.emergencyEventId ?? linked?.emergencyEventId ?? null,
        closedAt: closed?.at ?? null,
        closedByName: closed ? staffName(trip.tenantId, closed.actorStaffProfileId) : null,
        foundCheckpointId: closed?.checkpointId ?? null,
        foundCheckpointName: closed?.checkpointId
          ? (cpNames.get(closed.checkpointId) ?? closed.checkpointId)
          : null,
      };
    }),
  });
}
