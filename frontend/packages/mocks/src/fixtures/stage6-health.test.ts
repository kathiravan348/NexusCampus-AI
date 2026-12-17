import {
  AdministrationOutcomeSchema,
  AllergySchema,
  ClinicOutcomeSchema,
  ClinicVisitSchema,
  HealthIncidentSchema,
  ImmunisationSchema,
  ImmunisationSourceSchema,
  MedicationAdministrationSchema,
  MedicationOrderSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { EMERGENCY_EVENTS } from "./emergency";
import { ALLERGIES, CLINIC_VISITS, IMMUNISATIONS } from "./health";
import { HEALTH_INCIDENTS, MEDICATION_ADMINISTRATIONS, MEDICATION_ORDERS } from "./health-2";
import { CAMPUS, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import * as IDS from "./ids-stage6-health";
import { LEARNERS } from "./learner-records";
import { ROLE_PROFILES } from "./role-profiles";

type Parser = { safeParse(value: unknown): { error?: unknown } };

const campusTenant = new Map<string, string>([
  [CAMPUS.littleSteps, TENANT.littleSteps],
  [CAMPUS.riversideNorth, TENANT.riverside],
  [CAMPUS.riversideSouth, TENANT.riverside],
  [CAMPUS.northbridge, TENANT.northbridge],
  [CAMPUS.apex, TENANT.apex],
  [CAMPUS.harmony, TENANT.harmony],
]);
const profiles = new Map(ROLE_PROFILES.map((p) => [p.id, p]));
const learners = new Map(LEARNERS.map((l) => [l.id, l]));
const orders = new Map(MEDICATION_ORDERS.map((o) => [o.id, o]));
const visits = new Map(CLINIC_VISITS.map((v) => [v.id, v]));
const sorted = (ids: readonly string[]) => [...ids].sort();
const staffOf = (id: string) =>
  profiles.get(id)?.kind === "staff" ? profiles.get(id)?.tenantId : null;

describe("Stage 6 M61 fixtures (NEX-514)", () => {
  it("parse with the M61 contracts and use the stable ids", () => {
    const sets: [Parser, readonly { id: string }[], Record<string, string>][] = [
      [ClinicVisitSchema, CLINIC_VISITS, IDS.CLINIC_VISIT],
      [AllergySchema, ALLERGIES, IDS.ALLERGY],
      [ImmunisationSchema, IMMUNISATIONS, IDS.IMMUNISATION],
      [MedicationOrderSchema, MEDICATION_ORDERS, IDS.MEDICATION_ORDER],
      [MedicationAdministrationSchema, MEDICATION_ADMINISTRATIONS, IDS.MEDICATION_ADMINISTRATION],
      [HealthIncidentSchema, HEALTH_INCIDENTS, IDS.HEALTH_INCIDENT],
    ];
    for (const [schema, rows, ids] of sets) {
      for (const row of rows) expect(schema.safeParse(row).error, row.id).toBeUndefined();
      expect(sorted(rows.map((r) => r.id))).toEqual(sorted(Object.values(ids)));
    }
    const clientIds = [...CLINIC_VISITS, ...MEDICATION_ADMINISTRATIONS].map((r) => r.clientId);
    expect(new Set(clientIds).size).toBe(clientIds.length);
  });

  it("keep patients, learners, staff and campuses inside each row's tenant", () => {
    for (const row of CLINIC_VISITS) {
      expect(campusTenant.get(row.campusId), row.id).toBe(row.tenantId);
      const patient = profiles.get(row.patientRefId);
      expect(patient?.kind, row.id).toBe(row.patientKind);
      expect(patient?.tenantId, row.id).toBe(row.tenantId);
      expect(staffOf(row.seenByStaffProfileId), row.id).toBe(row.tenantId);
    }
    for (const row of [...ALLERGIES, ...IMMUNISATIONS, ...MEDICATION_ORDERS, ...HEALTH_INCIDENTS]) {
      expect(learners.get(row.learnerId)?.tenantId, row.id).toBe(row.tenantId);
    }
    for (const row of IMMUNISATIONS)
      expect(staffOf(row.recordedByStaffProfileId), row.id).toBe(row.tenantId);
    for (const row of MEDICATION_ORDERS)
      expect(staffOf(row.createdByStaffProfileId), row.id).toBe(row.tenantId);
    for (const row of HEALTH_INCIDENTS) {
      expect(campusTenant.get(row.campusId), row.id).toBe(row.tenantId);
      expect(staffOf(row.reportedByStaffProfileId), row.id).toBe(row.tenantId);
    }
  });

  it("log doses against an order of the same tenant, not before it starts", () => {
    for (const row of MEDICATION_ADMINISTRATIONS) {
      const order = orders.get(row.orderId);
      expect(order?.tenantId, row.id).toBe(row.tenantId);
      expect(row.givenAt.slice(0, 10) >= (order?.startsOn ?? "9"), row.id).toBe(true);
      expect(staffOf(row.givenByStaffProfileId), row.id).toBe(row.tenantId);
    }
    expect(new Set(MEDICATION_ADMINISTRATIONS.map((r) => r.outcome))).toEqual(
      new Set(AdministrationOutcomeSchema.options),
    );
    expect(MEDICATION_ORDERS.some((o) => o.endsOn !== null && o.endsOn < "2026-12-17")).toBe(true);
    expect(MEDICATION_ORDERS.some((o) => o.consentFileId !== null)).toBe(true);
  });

  it("link incidents to a visit of the same learner and to an event of the same tenant", () => {
    for (const row of HEALTH_INCIDENTS) {
      if (row.clinicVisitId !== null) {
        const visit = visits.get(row.clinicVisitId);
        const learner = learners.get(row.learnerId);
        expect(visit?.tenantId, row.id).toBe(row.tenantId);
        expect(profiles.get(visit?.patientRefId ?? "")?.personId, row.id).toBe(learner?.personId);
      }
      if (row.emergencyEventId !== null) {
        const event = EMERGENCY_EVENTS.find((e) => e.id === row.emergencyEventId);
        expect(event?.tenantId, row.id).toBe(row.tenantId);
      }
    }
    expect(new Set(HEALTH_INCIDENTS.map((r) => r.injury)).size).toBe(3);
    expect(
      HEALTH_INCIDENTS.find((r) => r.learnerId === LEARNER.rvOliver)?.emergencyEventId,
    ).not.toBeNull();
  });

  it("cover outcomes, sources, severities and the per-tenant minimum", () => {
    const outcomes = new Set(CLINIC_VISITS.map((v) => v.outcome));
    for (const o of ClinicOutcomeSchema.options) expect(outcomes, o).toContain(o);
    expect(outcomes).toContain(null);
    expect(CLINIC_VISITS.some((v) => v.patientKind === "staff")).toBe(true);
    for (const tenantId of Object.values(TENANT)) {
      expect(
        CLINIC_VISITS.some((v) => v.tenantId === tenantId),
        tenantId,
      ).toBe(true);
    }
    expect(new Set(IMMUNISATIONS.map((r) => r.source))).toEqual(
      new Set(ImmunisationSourceSchema.options),
    );
    expect(ALLERGIES.find((a) => a.learnerId === LEARNER.lsKavya)?.allergenTags).toEqual(["eggs"]);
    expect(ALLERGIES.some((a) => a.severity === "anaphylaxis")).toBe(true);
    expect(ALLERGIES.some((a) => a.allergenTags.length === 0)).toBe(true);
    expect(ALLERGIES.some((a) => a.verifiedByStaffProfileId === null)).toBe(true);
  });

  it("hold no phone numbers or email addresses in any text", () => {
    const text = JSON.stringify([
      CLINIC_VISITS,
      ALLERGIES,
      IMMUNISATIONS,
      MEDICATION_ORDERS,
      MEDICATION_ADMINISTRATIONS,
      HEALTH_INCIDENTS,
    ]);
    expect(text).not.toMatch(/\+\d{6,}/);
    expect(text).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
  });
});
