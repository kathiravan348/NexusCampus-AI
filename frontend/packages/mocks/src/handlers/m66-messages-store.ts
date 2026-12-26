import {
  TripMessagesSchema,
  type Trip,
  type TripMessageKind,
  type TripMessages,
} from "@nexus/contracts";
import { ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import {
  isCleared,
  journeyParticipants,
  journeyStore,
  latestClearanceMap,
  latestMarksMap,
  type StoredCheckpoint,
} from "./m66-journey-store";
import { expectedAtCheckpoint, movementsStore } from "./m66-movements-store";
import { latestMovements, LEAVES } from "./m66-readiness-store";
import { travelStore } from "./m66-travel-store";
import { newId } from "./write";

interface StoredMessage {
  id: string;
  tripId: string;
  checkpointId: string;
  learnerId: string;
  kind: TripMessageKind;
  countedAt: string;
}

const stores = new WeakMap<object, StoredMessage[]>();
export function messagesStore(): StoredMessage[] {
  let rows = stores.get(mockDb.trips);
  if (!rows) {
    rows = [];
    stores.set(mockDb.trips, rows);
  }
  return rows;
}

function planned(trip: Trip): StoredCheckpoint[] {
  return journeyStore()
    .checkpoints.filter((c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
}

function messageKind(trip: Trip, cp: StoredCheckpoint): TripMessageKind | null {
  if (cp.kind === "departure") return "left";
  if (cp.kind === "return") return "returned";
  // The place is the first activity; without one, the first stop that is not a rest, meal or driver stop of a bus.
  const busStops = new Set(travelStore().stops.map((s) => s.checkpointId));
  const points = planned(trip).filter(
    (c) => (c.kind === "activity" || c.kind === "stop") && !busStops.has(c.id),
  );
  const place = points.find((c) => c.kind === "activity") ?? points[0];
  return place?.id === cp.id ? "arrived" : null;
}

function minorPerson(tenantId: string, learnerId: string) {
  const learner = ofTenant(mockDb.learners, tenantId).find((l) => l.id === learnerId);
  const person = ofTenant(mockDb.people, tenantId).find((p) => p.id === learner?.personId);
  return person?.isMinor && person.retentionState === "active" ? person : undefined;
}

/** After a mark or a clearance: one message per learner and point, only for learners counted present. */
export function notifyCount(trip: Trip, checkpointId: string): void {
  const js = journeyStore();
  const cps = planned(trip);
  const cp = cps.find((c) => c.id === checkpointId);
  const kind = cp ? messageKind(trip, cp) : null;
  if (!cp || !kind) return;
  const clearance = latestClearanceMap(js.clearances.filter((c) => c.checkpointId === cp.id)).get(
    cp.id,
  );
  const marks = latestMarksMap(js.marks.filter((m) => m.checkpointId === cp.id));
  const roster = journeyParticipants(trip);
  const expected = expectedAtCheckpoint(trip, roster, cps, cp, marks, clearance);
  if (!isCleared(expected, cp.id, marks, clearance)) return;
  const ms = movementsStore();
  const closed = new Set(
    ms.actions
      .filter((a) => a.kind === "closed_found" || a.kind === "closed_emergency")
      .map((a) => a.caseId),
  );
  const missing = new Set(
    ms.cases
      .filter(
        (c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion && !closed.has(c.id),
      )
      .map((c) => `${c.personKind}:${c.personRefId}`),
  );
  const moved = latestMovements(trip);
  const rows = messagesStore();
  for (const mark of marks.values()) {
    const key = `${mark.personKind}:${mark.personRefId}`;
    if (
      mark.personKind !== "learner" ||
      mark.status !== "present" ||
      missing.has(key) ||
      LEAVES.has(moved.get(key) ?? "") ||
      !minorPerson(trip.tenantId, mark.personRefId) ||
      rows.some((r) => r.checkpointId === cp.id && r.learnerId === mark.personRefId)
    )
      continue;
    rows.push({
      id: newId("tmg"),
      tripId: trip.id,
      checkpointId: cp.id,
      learnerId: mark.personRefId,
      kind,
      countedAt: mark.recordedAt,
    });
  }
}

/** The caller's own children: explicit responsibility now and when counted, never a restricted guardian. */
export function buildMessages(viewer: Viewer, trip: Trip): TripMessages {
  const { tenantId } = trip;
  const today = tenantDate(tenantId);
  const links = ofTenant(mockDb.guardianRelationships, tenantId).filter(
    (r) =>
      r.guardianPersonId === viewer.personId &&
      r.parentalResponsibility &&
      r.pickupRight !== "court_restricted" &&
      r.effectiveFrom <= today &&
      (r.effectiveTo === null || r.effectiveTo >= today),
  );
  const items = messagesStore()
    .filter((row) => row.tripId === trip.id)
    .flatMap((row) => {
      const person = minorPerson(tenantId, row.learnerId);
      const day = tenantDate(tenantId, new Date(row.countedAt));
      if (!person) return [];
      if (!links.some((r) => r.learnerPersonId === person.id && r.effectiveFrom <= day)) return [];
      return [
        {
          id: row.id,
          learnerId: row.learnerId,
          name: person.preferredName || person.legalName,
          kind: row.kind,
          countedAt: row.countedAt,
        },
      ];
    })
    .sort((a, b) => Date.parse(a.countedAt) - Date.parse(b.countedAt) || a.id.localeCompare(b.id));
  return TripMessagesSchema.parse({ tripId: trip.id, items });
}
