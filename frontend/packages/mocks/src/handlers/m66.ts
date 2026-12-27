import {
  IdSchema,
  RiskAssessmentSchema,
  TripAiDecisionSchema,
  TripAiDraftSchema,
  TripConsentSchema,
  TripMedicalSummarySchema,
  TripPaymentSchema,
  TripRollCallSchema,
  TripSchema,
  TripStatusSchema,
  TripVersionSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, apiError, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { campusesWithin } from "./m61Places";
import { found, get, list, sorted, newest } from "./route";
import { appendAudit } from "./write";

const READ = { module: "M66", permission: "m66.trips.read" } as const;
const MANAGE = { module: "M66", permission: "m66.trips.manage" } as const;

/** Trips of the campuses where the viewer manages trips, as the backend's `managed` (NEX-882). */
export function managedTripIds(viewer: Viewer): ReadonlySet<string> {
  const campuses = campusesWithin(viewer, MANAGE.permission);
  return new Set(
    ofTenant(mockDb.trips, viewer.tenantId)
      .filter((row) => campuses.has(row.campusId))
      .map((row) => row.id),
  );
}

const allergySeverityRank = { anaphylaxis: 0, severe: 1, moderate: 2, mild: 3 } as const;

export function maySign(viewer: Viewer, id: string) {
  const { tenantId, personId } = viewer;
  const day = tenantDate(tenantId);
  const learner = ofTenant(mockDb.learners, tenantId).find((x) => x.id === id);
  const person = ofTenant(mockDb.people, tenantId).find((x) => x.id === learner?.personId);
  if (!person || person.retentionState !== "active" || !viewer.permissions.has("m66.consent.give"))
    return false;
  const kind = person.isMinor ? "guardian" : "learner";
  if (
    !ofTenant(mockDb.roleProfiles, tenantId).some(
      (p) =>
        p.kind === kind &&
        p.personId === personId &&
        p.status === "active" &&
        p.effectiveFrom <= day &&
        (!p.effectiveTo || p.effectiveTo >= day),
    )
  )
    return false;
  return person.isMinor
    ? person.id !== personId && ownLearnerIds(viewer).has(id)
    : person.id === personId;
}

function activeStaff(viewer: Viewer) {
  const today = tenantDate(viewer.tenantId);
  return ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
    (row) =>
      row.personId === viewer.personId &&
      row.kind === "staff" &&
      row.status === "active" &&
      row.effectiveFrom <= today &&
      (row.effectiveTo === null || row.effectiveTo >= today),
  );
}

export function staffedTripIds(viewer: Viewer): Set<string> {
  const staff = activeStaff(viewer);
  if (!staff) return new Set();
  return new Set(
    ofTenant(mockDb.trips, viewer.tenantId)
      .filter(
        (row) =>
          row.leaderStaffProfileId === staff.id || row.staffStaffProfileIds.includes(staff.id),
      )
      .map((row) => row.id),
  );
}

export function familyTripIds(viewer: Viewer): Set<string> {
  const own = ownLearnerIds(viewer);
  return new Set(
    ofTenant(mockDb.trips, viewer.tenantId)
      .filter((row) => row.status !== "planning" && row.learnerIds.some((id) => own.has(id)))
      .map((row) => row.id),
  );
}

export function scopedTrip(viewer: Viewer, tripId: string) {
  const managed = managedTripIds(viewer);
  const staffed = staffedTripIds(viewer);
  const family = familyTripIds(viewer);
  return found(
    ofTenant(mockDb.trips, viewer.tenantId).find(
      (row) =>
        row.id === tripId && (managed.has(row.id) || staffed.has(row.id) || family.has(row.id)),
    ),
  );
}

function invalidFilter(path: string): never {
  throw new ApiFailure("invalid_request", [{ path, message: "Invalid filter value" }]);
}

function filterValue<T>(
  url: URL,
  key: string,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
): T | null {
  const value = url.searchParams.get(key)?.trim() ?? null;
  if (value === null) return null;
  const parsed = schema.safeParse(value);
  if (!parsed.success) invalidFilter(key);
  return parsed.data;
}

function requiredTripId(url: URL): string {
  const id = filterValue(url, "tripId", IdSchema);
  if (id === null) invalidFilter("tripId");
  return id;
}

export const m66Handlers = [
  get("/trip-medical-summaries", READ, async (ctx) => {
    const { viewer } = ctx;
    const tenantId = viewer.tenantId;
    if (!viewer.permissions.has("m66.rollcall.record")) throw new ApiFailure("forbidden");
    const parsed = IdSchema.safeParse(ctx.url.searchParams.get("tripId")?.trim());
    if (!parsed.success) {
      return apiError(422, "invalid_request", [
        { path: "tripId", message: "Invalid filter value" },
      ]);
    }
    const tripId = parsed.data;
    const trip = found(ofTenant(mockDb.trips, tenantId).find((row) => row.id === tripId));
    if (activeStaff(viewer)?.id !== trip.leaderStaffProfileId) throw new ApiFailure("forbidden");
    const version = found(
      ofTenant(mockDb.tripVersions, tenantId).find(
        (row) => row.tripId === tripId && row.version === trip.currentVersion,
      ),
    );
    const today = tenantDate(tenantId);
    const availableFrom = tenantDate(tenantId, new Date(version.departsAt));
    const availableTo = tenantDate(tenantId, new Date(version.returnsAt));
    if (
      !["confirmed", "running"].includes(trip.status) ||
      today < availableFrom ||
      today > availableTo
    ) {
      throw new ApiFailure("forbidden", [
        { path: "outside_trip_dates", message: "Outside trip dates" },
      ]);
    }
    const latest = new Map<string, Map<string, (typeof mockDb.tripConsents)[number]>>();
    for (const consent of ofTenant(mockDb.tripConsents, tenantId)
      .filter((row) => row.tripId === tripId && row.tripVersion === trip.currentVersion)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id))) {
      const learner = ofTenant(mockDb.learners, tenantId).find((x) => x.id === consent.learnerId);
      const person = ofTenant(mockDb.people, tenantId).find((x) => x.id === learner?.personId);
      if (!person || person.isMinor === (person.id === consent.guardianPersonId)) continue;
      const guardians = latest.get(consent.learnerId) ?? new Map();
      guardians.set(consent.guardianPersonId, consent);
      latest.set(consent.learnerId, guardians);
    }
    const rows = trip.learnerIds
      .filter((id) => {
        const consents = [...(latest.get(id)?.values() ?? [])];
        return (
          consents.every((row) => row.decision === "given") &&
          consents.some((row) => row.medicalNoteShared)
        );
      })
      .map((learnerId) => ({
        tripId,
        learnerId,
        availableFrom,
        availableTo,
        allergies: ofTenant(mockDb.allergies, tenantId)
          .filter((row) => row.learnerId === learnerId)
          .sort(
            (a, b) =>
              allergySeverityRank[a.severity] - allergySeverityRank[b.severity] ||
              a.id.localeCompare(b.id),
          )
          .slice(0, 20)
          .map(({ allergen, severity, reaction }) => ({ allergen, severity, reaction })),
        medications: ofTenant(mockDb.medicationOrders, tenantId)
          .filter(
            (row) =>
              row.learnerId === learnerId &&
              row.startsOn <= today &&
              (row.endsOn === null || row.endsOn >= today),
          )
          .sort((a, b) => a.id.localeCompare(b.id))
          .slice(0, 20)
          .map(({ name, dose, route, schedule, instructions }) => ({
            name,
            dose,
            route,
            schedule,
            instructions,
          })),
      }));
    const response = list(ctx, rows, pageSchema(TripMedicalSummarySchema));
    response.headers.set("Cache-Control", "no-store");
    await appendAudit(viewer, {
      module: "M66",
      action: "m66.medicalSummary.read",
      targetType: "trip",
      targetId: tripId,
      fields: ["allergies", "medications"],
    });
    return response;
  }),
  get("/trips", READ, (ctx) => {
    const { viewer } = ctx;
    const status = filterValue(ctx.url, "status", TripStatusSchema);
    const managed = managedTripIds(viewer);
    const staffed = staffedTripIds(viewer);
    const family = familyTripIds(viewer);
    const own = ownLearnerIds(viewer);
    const rows = ofTenant(mockDb.trips, viewer.tenantId)
      .filter(
        (row) =>
          (status === null || row.status === status) &&
          (managed.has(row.id) || staffed.has(row.id) || family.has(row.id)),
      )
      .map((row) =>
        managed.has(row.id) || staffed.has(row.id)
          ? row
          : {
              ...row,
              consentLearnerIds: row.learnerIds.filter((id) => maySign(viewer, id)),
              learnerIds: row.learnerIds.filter((id) => own.has(id)),
            },
      )
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return list(ctx, rows, pageSchema(TripSchema));
  }),
  get("/trip-versions", READ, (ctx) => {
    const trip = scopedTrip(ctx.viewer, requiredTripId(ctx.url));
    const rows = ofTenant(mockDb.tripVersions, ctx.viewer.tenantId)
      .filter((row) => row.tripId === trip.id)
      .sort((a, b) => a.version - b.version);
    return list(ctx, rows, pageSchema(TripVersionSchema));
  }),
  get("/risk-assessments", READ, (ctx) => {
    const trip = scopedTrip(ctx.viewer, requiredTripId(ctx.url));
    if (!managedTripIds(ctx.viewer).has(trip.id) && !staffedTripIds(ctx.viewer).has(trip.id)) {
      throw new ApiFailure("not_found");
    }
    const versions = new Map(
      ofTenant(mockDb.tripVersions, ctx.viewer.tenantId)
        .filter((row) => row.tripId === trip.id)
        .map((row) => [row.id, row.version]),
    );
    const rows = ofTenant(mockDb.riskAssessments, ctx.viewer.tenantId)
      .filter((row) => versions.has(row.tripVersionId))
      .sort((a, b) => versions.get(a.tripVersionId)! - versions.get(b.tripVersionId)!);
    return list(ctx, rows, pageSchema(RiskAssessmentSchema));
  }),
  get("/trip-consents", READ, (ctx) => {
    const { viewer } = ctx;
    const tripId = filterValue(ctx.url, "tripId", IdSchema);
    const learnerId = filterValue(ctx.url, "learnerId", IdSchema);
    if (tripId !== null) scopedTrip(viewer, tripId);
    const managed = managedTripIds(viewer);
    const staffed = staffedTripIds(viewer);
    const family = familyTripIds(viewer);
    const own = ownLearnerIds(viewer);
    const self = new Set(
      ofTenant(mockDb.learners, viewer.tenantId)
        .filter((row) => row.personId === viewer.personId)
        .map((row) => row.id),
    );
    const rows = ofTenant(mockDb.tripConsents, viewer.tenantId)
      .filter(
        (row) =>
          (tripId === null || row.tripId === tripId) &&
          (learnerId === null || row.learnerId === learnerId) &&
          (managed.has(row.tripId) ||
            staffed.has(row.tripId) ||
            (family.has(row.tripId) &&
              own.has(row.learnerId) &&
              (row.guardianPersonId === viewer.personId || self.has(row.learnerId)))),
      )
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return list(ctx, rows, pageSchema(TripConsentSchema));
  }),
  get("/trip-payments", READ, (ctx) => {
    const { viewer } = ctx;
    const tripId = filterValue(ctx.url, "tripId", IdSchema);
    if (tripId !== null) scopedTrip(viewer, tripId);
    const managed = managedTripIds(viewer);
    const family = familyTripIds(viewer);
    const own = ownLearnerIds(viewer);
    const rows = ofTenant(mockDb.tripPayments, viewer.tenantId).filter(
      (row) =>
        (tripId === null || row.tripId === tripId) &&
        (managed.has(row.tripId) || (family.has(row.tripId) && own.has(row.learnerId))),
    );
    return list(
      ctx,
      sorted(
        rows,
        newest((row) => row.at),
      ),
      pageSchema(TripPaymentSchema),
    );
  }),
  get("/trip-roll-calls", READ, (ctx) => {
    const { viewer } = ctx;
    const trip = scopedTrip(viewer, requiredTripId(ctx.url));
    const full = managedTripIds(viewer).has(trip.id) || staffedTripIds(viewer).has(trip.id);
    const own = ownLearnerIds(viewer);
    const rows = ofTenant(mockDb.tripRollCalls, viewer.tenantId)
      .filter((row) => row.tripId === trip.id)
      .map((row) =>
        full ? row : { ...row, marks: row.marks.filter((mark) => own.has(mark.learnerId)) },
      )
      .filter((row) => full || row.marks.length > 0)
      .sort((a, b) => Date.parse(a.takenAt) - Date.parse(b.takenAt));
    return list(ctx, rows, pageSchema(TripRollCallSchema));
  }),
  get("/trip-ai-drafts", MANAGE, (ctx) => {
    const { viewer } = ctx;
    const tripId = filterValue(ctx.url, "tripId", IdSchema);
    const decision = filterValue(ctx.url, "decision", TripAiDecisionSchema);
    if (tripId !== null) scopedTrip(viewer, tripId);
    const managed = managedTripIds(viewer);
    const versions = new Set(
      ofTenant(mockDb.tripVersions, viewer.tenantId)
        .filter((row) => managed.has(row.tripId) && (tripId === null || row.tripId === tripId))
        .map((row) => row.id),
    );
    const rows = ofTenant(mockDb.tripAiDrafts, viewer.tenantId)
      .filter(
        (row) =>
          versions.has(row.tripVersionId) && (decision === null || row.decision === decision),
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list(ctx, rows, pageSchema(TripAiDraftSchema));
  }),
];
