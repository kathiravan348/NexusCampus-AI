import {
  TripReadinessSchema,
  TripSafetyCodeSchema,
  type JourneyParticipant,
  type Trip,
  type TripReadiness,
  type TripReadinessCode,
  type TripReadinessItem,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { mockConsentStates } from "./m66-consents-store";
import { buildGroupsView } from "./m66-groups-view";
import { journeyParticipants } from "./m66-journey-store";
import { movementsStore } from "./m66-movements-store";
import { buildStaysView } from "./m66-stays-store";
import { buildTravelView } from "./m66-travel-store";
import { allowedAt } from "./m02Granting";
import { tenantRow } from "./m53-writes";
import { found } from "./route";

/** A person whose latest movement is one of these is not with the trip. */
export const LEAVES: ReadonlySet<string> = new Set(["not_travelling", "handed_over", "hospital"]);

export function latestMovements(trip: Trip): Map<string, string> {
  const rows = movementsStore()
    .movements.filter((m) => m.tripId === trip.id && m.tripVersion === trip.currentVersion)
    .sort(
      (a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt) || a.id.localeCompare(b.id),
    );
  return new Map(rows.map((m) => [`${m.personKind}:${m.personRefId}`, m.kind]));
}

function item(
  code: TripReadinessCode,
  open: boolean,
  more: { count?: number; people?: JourneyParticipant[]; waived?: number } = {},
): TripReadinessItem {
  return {
    code,
    safety: TripSafetyCodeSchema.safeParse(code).success,
    state: open ? "open" : "done",
    openCount: more.people ? more.people.length : (more.count ?? null),
    people: (more.people ?? []).map(({ kind, refId, name }) => ({ kind, refId, name })),
    waivedCount: more.waived ?? null,
  };
}

function travellers(trip: Trip): JourneyParticipant[] {
  const latest = latestMovements(trip);
  return journeyParticipants(trip).filter(
    (p) => !LEAVES.has(latest.get(`${p.kind}:${p.refId}`) ?? ""),
  );
}

export function readinessItems(
  viewer: Viewer,
  trip: Trip,
  staffId: string | undefined,
): TripReadinessItem[] {
  const { tenantId } = trip;
  const campus = tenantRow(mockDb.campuses, tenantId, trip.campusId);
  const plan = found(
    ofTenant(mockDb.tripVersions, tenantId).find(
      (v) => v.tripId === trip.id && v.version === trip.currentVersion,
    ),
  );
  const people = travellers(trip);
  const learners = people.filter((p) => p.kind === "learner");
  const staff = people.filter((p) => p.kind === "staff");
  const approved = ofTenant(mockDb.riskAssessments, tenantId).some(
    (r) => r.tripVersionId === plan.id && r.approvedAt !== null,
  );
  const consent = mockConsentStates(
    trip,
    learners.map((p) => p.refId),
  );
  const noConsent = learners.filter((p) => consent.get(p.refId) !== "given");
  const firstDay = tenantDate(tenantId, new Date(plan.departsAt));
  const lastDay = tenantDate(tenantId, new Date(plan.returnsAt));
  const profiles = new Map(ofTenant(mockDb.roleProfiles, tenantId).map((p) => [p.id, p]));
  const away = staff.filter((p) => {
    const profile = profiles.get(p.refId);
    return !(
      profile?.kind === "staff" &&
      profile.status === "active" &&
      profile.effectiveFrom <= firstDay &&
      (profile.effectiveTo === null || profile.effectiveTo >= lastDay)
    );
  });
  const out = [
    item("risk_approval", !approved),
    item("consent", noConsent.length > 0 || learners.length === 0, { people: noConsent }),
    item("staff_active", away.length > 0 || staff.length === 0, { people: away }),
  ];

  const groups = buildGroupsView(viewer, trip);
  const placed = new Map(
    groups.placements.map((p) => [`${p.personKind}:${p.personRefId}`, p.groupId]),
  );
  if (groups.buses.length > 0) {
    const travel = buildTravelView(viewer, trip, staffId);
    const noBus = people.filter((p) => !placed.has(`${p.kind}:${p.refId}`));
    const waiting = travel.buses.filter((b) => !b.readyForDeparture).length;
    out.push(
      item("bus_places", noBus.length > 0, { people: noBus }),
      item("bus_checks", waiting > 0, { count: waiting }),
    );
    if (travel.buses.some((b) => b.drivers.length > 0)) {
      const hours = item("driving_hours", travel.breaches.length > 0, {
        count: travel.breaches.length,
      });
      // Without a rule nobody checked the hours, so the list must not call them done.
      out.push(travel.drivingRule ? hours : { ...hours, state: "unchecked" });
    }
    const noPhone = travel.buses.filter((b) => b.schoolPhone === null).length;
    out.push(item("school_contact", noPhone > 0, { count: noPhone }));
  }
  if (plan.overnight) {
    const stays = buildStaysView(viewer, trip);
    const noRoom = new Set(
      stays.nights.flatMap((n) => n.unassignedLearners.map((p) => p.learnerId)),
    );
    const nights = stays.nightsWithoutDuty.length;
    out.push(
      item("night_duty", nights > 0, { count: nights }),
      item(
        "night_rooms",
        learners.some((p) => noRoom.has(p.refId)),
        {
          people: learners.filter((p) => noRoom.has(p.refId)),
        },
      ),
    );
  }
  if (plan.costPerLearner > 0) {
    const methods = new Map(
      ofTenant(mockDb.tripPayments, tenantId)
        .filter((p) => p.tripId === trip.id)
        .map((p) => [p.learnerId, p.method]),
    );
    const unpaid = learners.filter((p) => !methods.has(p.refId));
    const waived = learners.filter((p) => methods.get(p.refId) === "waived").length;
    // Trip staff see that a cost is open, never whose or how many.
    const manager = allowedAt(viewer, "m66.trips.manage", campus.institutionId, campus.id);
    out.push(item("cost", unpaid.length > 0, manager ? { people: unpaid, waived } : {}));
  }
  const noGroup = learners.filter((p) => !placed.get(`${p.kind}:${p.refId}`));
  out.push(item("groups", noGroup.length > 0, { people: noGroup }));
  return out;
}

const blocks = (row: TripReadinessItem) => row.safety && row.state === "open";

export function buildReadiness(
  viewer: Viewer,
  trip: Trip,
  staffId: string | undefined,
): TripReadiness {
  const items = readinessItems(viewer, trip, staffId);
  const learners = travellers(trip).filter((p) => p.kind === "learner");
  const versions = ofTenant(mockDb.tripVersions, trip.tenantId)
    .filter((v) => v.tripId === trip.id)
    .map((v) => v.version)
    .sort((a, b) => b - a);
  return TripReadinessSchema.parse({
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    tripStatus: trip.status,
    ready: !items.some(blocks),
    items,
    consentVersions: versions.map((version) => {
      const ids = learners.map((p) => p.refId);
      const states = mockConsentStates(trip, ids, version);
      const waiting = learners
        .filter((p) => states.get(p.refId) !== "given")
        .map((p) => ({ learnerId: p.refId, name: p.name, state: states.get(p.refId) }));
      return { version, givenCount: learners.length - waiting.length, waiting };
    }),
  });
}

/** No override: confirm and start wait until no safety item is open. */
export function requireReady(viewer: Viewer, trip: Trip, staffId: string | undefined): void {
  const open = readinessItems(viewer, trip, staffId).filter(blocks);
  if (open.length === 0) return;
  const message = "A safety item of this trip is still open.";
  throw new ApiFailure(
    "conflict",
    open.map((row) => ({ path: row.code, message })),
  );
}
