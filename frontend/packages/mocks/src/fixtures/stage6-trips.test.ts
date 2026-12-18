import {
  ConsentDecisionSchema,
  ConsentSignatureMethodSchema,
  RiskAssessmentSchema,
  TripAiDraftSchema,
  TripConsentSchema,
  TripPaymentSchema,
  TripRollCallSchema,
  TripRollCallStatusSchema,
  TripSchema,
  TripVersionSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { GUARDIAN_RELATIONSHIPS } from "./families";
import { CAMPUS, PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import * as IDS from "./ids-stage6-trips";
import { ROLE_PROFILES } from "./role-profiles";
import { INSTITUTIONS } from "./tenants";
import { RISK_ASSESSMENTS, TRIP_AI_DRAFTS, TRIP_VERSIONS, TRIPS } from "./trips";
import { TRIP_CONSENTS, TRIP_PAYMENTS, TRIP_ROLL_CALLS } from "./trips-2";

const fixtureSets = [
  [TripSchema, TRIPS, IDS.TRIP],
  [TripVersionSchema, TRIP_VERSIONS, IDS.TRIP_VERSION],
  [RiskAssessmentSchema, RISK_ASSESSMENTS, IDS.RISK_ASSESSMENT],
  [TripAiDraftSchema, TRIP_AI_DRAFTS, IDS.TRIP_AI_DRAFT],
  [TripConsentSchema, TRIP_CONSENTS, IDS.TRIP_CONSENT],
  [TripPaymentSchema, TRIP_PAYMENTS, IDS.TRIP_PAYMENT],
  [TripRollCallSchema, TRIP_ROLL_CALLS, IDS.TRIP_ROLL_CALL],
] as const;

const tenants = new Set<string>([TENANT.littleSteps, TENANT.riverside]);
const profiles = new Map(ROLE_PROFILES.map((row) => [row.id, row]));
const learnerPeople = new Map<string, string>(
  (Object.keys(LEARNER) as (keyof typeof LEARNER)[]).map((key) => [LEARNER[key], PERSON[key]]),
);
const trips = new Map(TRIPS.map((row) => [row.id, row]));
const versions = new Map(TRIP_VERSIONS.map((row) => [row.id, row]));
const drafts = new Map(TRIP_AI_DRAFTS.map((row) => [row.id, row]));

function expectStaff(id: string, tenantId: string) {
  expect(profiles.get(id)).toMatchObject({ tenantId, kind: "staff" });
}

function expectLearner(id: string, tenantId: string) {
  expect(
    ROLE_PROFILES.some(
      (row) =>
        row.personId === learnerPeople.get(id) &&
        row.tenantId === tenantId &&
        row.kind === "learner",
    ),
  ).toBe(true);
}

describe("Stage 6 M66 fixtures (NEX-547)", () => {
  it("parses each row and uses unique stable IDs for entitled tenants", () => {
    const allIds: string[] = [];
    for (const [schema, rows, ids] of fixtureSets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        expect(tenants.has(row.tenantId), row.id).toBe(true);
        allIds.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual(
        Object.values(ids)
          .flatMap((group) => Object.values(group))
          .sort(),
      );
    }
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(new Set(TRIPS.map((row) => row.tenantId))).toEqual(tenants);
  });

  it("covers trip statuses and same-tenant staff, learners and campuses", () => {
    expect(new Set(TRIPS.map((row) => row.status))).toEqual(
      new Set(["planning", "open_for_consent", "confirmed", "completed", "cancelled"]),
    );
    for (const trip of TRIPS) {
      const campuses =
        trip.tenantId === TENANT.littleSteps
          ? [CAMPUS.littleSteps]
          : [CAMPUS.riversideNorth, CAMPUS.riversideSouth];
      expect(campuses).toContain(trip.campusId);
      expectStaff(trip.leaderStaffProfileId, trip.tenantId);
      for (const id of trip.staffStaffProfileIds) expectStaff(id, trip.tenantId);
      for (const id of trip.learnerIds) expectLearner(id, trip.tenantId);
      expect(
        TRIP_VERSIONS.filter((row) => row.tripId === trip.id).map((row) => row.version),
      ).toEqual(Array.from({ length: trip.currentVersion }, (_, i) => i + 1));
    }
  });

  it("keeps version itineraries, currency and assessments consistent", () => {
    expect(TRIPS.filter((row) => row.currentVersion === 2)).toHaveLength(1);
    expect(TRIP_VERSIONS.some((row) => row.overnight)).toBe(true);
    expect(TRIP_VERSIONS.some((row) => row.costPerLearner === 0)).toBe(true);
    for (const version of TRIP_VERSIONS) {
      const trip = trips.get(version.tripId);
      expect(trip).toMatchObject({ tenantId: version.tenantId });
      expect(version.currency).toBe(
        INSTITUTIONS.find((row) => row.tenantId === version.tenantId)?.locale.currency,
      );
      for (const stop of version.itinerary) {
        expect(Date.parse(stop.at)).toBeGreaterThanOrEqual(Date.parse(version.departsAt));
        expect(Date.parse(stop.at)).toBeLessThanOrEqual(Date.parse(version.returnsAt));
      }
      if (trip?.status !== "planning") {
        expect(RISK_ASSESSMENTS.filter((row) => row.tripVersionId === version.id)).toHaveLength(1);
      }
    }
    for (const assessment of RISK_ASSESSMENTS) {
      expect(versions.get(assessment.tripVersionId)).toMatchObject({
        tenantId: assessment.tenantId,
      });
      if (assessment.approvedByStaffProfileId) {
        expectStaff(assessment.approvedByStaffProfileId, assessment.tenantId);
      }
      if (assessment.aiDraftId) {
        expect(drafts.get(assessment.aiDraftId)).toMatchObject({
          tenantId: assessment.tenantId,
          tripVersionId: assessment.tripVersionId,
          decision: "accepted",
          hazards: assessment.hazards,
        });
      }
    }
    expect(RISK_ASSESSMENTS.some((row) => row.approvedAt === null)).toBe(true);
    expect(RISK_ASSESSMENTS.some((row) => row.approvedAt !== null)).toBe(true);
    expect(RISK_ASSESSMENTS.some((row) => row.aiDraftId !== null)).toBe(true);
    expect(new Set(TRIP_AI_DRAFTS.map((row) => row.decision))).toEqual(
      new Set(["pending", "accepted", "rejected"]),
    );
    for (const draft of TRIP_AI_DRAFTS) {
      expect(versions.get(draft.tripVersionId)).toMatchObject({ tenantId: draft.tenantId });
      if (draft.decidedByStaffProfileId) expectStaff(draft.decidedByStaffProfileId, draft.tenantId);
    }
  });

  it("ties append-only consent to the guardian, learner and version", () => {
    expect(new Set(TRIP_CONSENTS.map((row) => row.decision))).toEqual(
      new Set(ConsentDecisionSchema.options),
    );
    expect(new Set(TRIP_CONSENTS.map((row) => row.signatureMethod))).toEqual(
      new Set(ConsentSignatureMethodSchema.options),
    );
    expect(TRIP_CONSENTS.some((row) => row.medicalNoteShared)).toBe(true);
    for (const consent of TRIP_CONSENTS) {
      expect(trips.get(consent.tripId)).toMatchObject({ tenantId: consent.tenantId });
      expect(trips.get(consent.tripId)?.learnerIds).toContain(consent.learnerId);
      expectLearner(consent.learnerId, consent.tenantId);
      expect(
        TRIP_VERSIONS.some(
          (row) =>
            row.tripId === consent.tripId &&
            row.tenantId === consent.tenantId &&
            row.version === consent.tripVersion,
        ),
      ).toBe(true);
      expect(
        GUARDIAN_RELATIONSHIPS.some(
          (row) =>
            row.tenantId === consent.tenantId &&
            row.learnerPersonId === learnerPeople.get(consent.learnerId) &&
            row.guardianPersonId === consent.guardianPersonId,
        ),
      ).toBe(true);
      if (consent.decision === "withdrawn") {
        expect(
          TRIP_CONSENTS.some(
            (row) =>
              row.tripId === consent.tripId &&
              row.tripVersion === consent.tripVersion &&
              row.learnerId === consent.learnerId &&
              row.guardianPersonId === consent.guardianPersonId &&
              row.decision === "given" &&
              row.at < consent.at,
          ),
        ).toBe(true);
      }
    }
    const original = TRIP_CONSENTS.find((row) => row.id === IDS.TRIP_CONSENT.rv.campOriginal);
    const revised = TRIP_CONSENTS.find((row) => row.id === IDS.TRIP_CONSENT.rv.campRevised);
    expect(original).toMatchObject({ tripVersion: 1, decision: "given" });
    expect(revised).toMatchObject({
      tripId: original?.tripId,
      learnerId: original?.learnerId,
      guardianPersonId: original?.guardianPersonId,
      tripVersion: 2,
      decision: "given",
    });
    expect(Date.parse(revised?.at ?? "")).toBeGreaterThan(Date.parse(original?.at ?? ""));
  });

  it("matches payment amounts and currency to the trip version", () => {
    expect(new Set(TRIP_PAYMENTS.map((row) => row.method))).toEqual(new Set(["online", "waived"]));
    for (const payment of TRIP_PAYMENTS) {
      const trip = trips.get(payment.tripId);
      expect(trip).toMatchObject({ tenantId: payment.tenantId });
      expect(trip?.learnerIds).toContain(payment.learnerId);
      expectLearner(payment.learnerId, payment.tenantId);
      const version = TRIP_VERSIONS.find(
        (row) => row.tripId === payment.tripId && row.version === trip?.currentVersion,
      );
      expect(version).toMatchObject({ costPerLearner: payment.amount, currency: payment.currency });
      if (payment.waivedByStaffProfileId)
        expectStaff(payment.waivedByStaffProfileId, payment.tenantId);
    }
  });

  it("keeps offline roll calls within the completed trip and its learner group", () => {
    expect(new Set(TRIP_ROLL_CALLS.flatMap((row) => row.marks.map((mark) => mark.status)))).toEqual(
      new Set(TripRollCallStatusSchema.options),
    );
    expect(new Set(TRIP_ROLL_CALLS.map((row) => row.clientId)).size).toBe(TRIP_ROLL_CALLS.length);
    expect(TRIP_ROLL_CALLS.some((row) => row.deviceId !== null)).toBe(true);
    for (const rollCall of TRIP_ROLL_CALLS) {
      const trip = trips.get(rollCall.tripId);
      expect(trip).toMatchObject({ tenantId: rollCall.tenantId, status: "completed" });
      expect([trip?.leaderStaffProfileId, ...(trip?.staffStaffProfileIds ?? [])]).toContain(
        rollCall.takenByStaffProfileId,
      );
      expectStaff(rollCall.takenByStaffProfileId, rollCall.tenantId);
      const version = TRIP_VERSIONS.find(
        (row) => row.tripId === rollCall.tripId && row.version === trip?.currentVersion,
      );
      expect(Date.parse(rollCall.takenAt)).toBeGreaterThanOrEqual(
        Date.parse(version?.departsAt ?? ""),
      );
      expect(Date.parse(rollCall.takenAt)).toBeLessThanOrEqual(
        Date.parse(version?.returnsAt ?? ""),
      );
      for (const mark of rollCall.marks) {
        expect(trip?.learnerIds).toContain(mark.learnerId);
        expectLearner(mark.learnerId, rollCall.tenantId);
      }
    }
  });

  it("contains no phone numbers, emails or strings of eight or more digits", () => {
    const serialized = JSON.stringify(fixtureSets.map(([, rows]) => rows));
    expect(serialized).not.toMatch(/\d{8,}/);
    expect(serialized).not.toMatch(
      /\+\d[\d ()-]{5,}\d|"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/,
    );
    expect(serialized).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
  });
});
