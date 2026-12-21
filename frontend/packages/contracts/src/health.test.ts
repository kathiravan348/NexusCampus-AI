import { describe, expect, it } from "vitest";
import {
  AllergyInputSchema,
  AllergySchema,
  AllergyUpdateInputSchema,
  ClinicVisitCloseInputSchema,
  ClinicVisitOpenInputSchema,
  ClinicVisitSchema,
  HealthFileUploadRequestSchema,
  HealthFileUploadSchema,
  HealthFileSchema,
  HealthIncidentInputSchema,
  HealthIncidentSchema,
  ImmunisationInputSchema,
  ImmunisationSchema,
  MedicationAdministrationInputSchema,
  MedicationAdministrationSchema,
  MedicationOrderSchema,
  MedicationOrderInputSchema,
  MedicationOrderEndInputSchema,
  type Allergy,
  type ClinicVisit,
  type HealthIncident,
  type Immunisation,
  type MedicationAdministration,
  type MedicationOrder,
} from "./health";

const openVisit: ClinicVisit = {
  id: "cv-1",
  tenantId: "ten-ax",
  campusId: "cmp-1",
  patientKind: "learner",
  patientRefId: "rp-learner-1",
  arrivedAt: "2026-12-18T05:00:00Z",
  leftAt: null,
  complaint: "Headache",
  assessment: null,
  outcome: null,
  guardianNotifiedAt: null,
  seenByStaffProfileId: "sp-nurse",
  clientId: "3d4e5f60-7182-4c9d-8ebf-2a3b4c5d6e7f",
  deviceId: "dev-clinic",
  createdAt: "2026-12-18T05:00:00Z",
  updatedAt: "2026-12-18T05:00:00Z",
};

const sentHome: ClinicVisit = {
  ...openVisit,
  id: "cv-2",
  leftAt: "2026-12-18T06:10:00Z",
  complaint: "Fever",
  assessment: "Temperature 38.6 °C",
  outcome: "sent_home",
  guardianNotifiedAt: "2026-12-18T05:20:00Z",
  updatedAt: "2026-12-18T06:10:00Z",
};

const inhaler: MedicationOrder = {
  id: "mo-1",
  tenantId: "ten-ax",
  learnerId: "lrn-1",
  name: "Salbutamol inhaler",
  dose: "2 puffs",
  route: "inhaled",
  schedule: "as_needed",
  instructions: "Before sport and when wheezing",
  startsOn: "2026-06-01",
  endsOn: null,
  consentFileId: "file_consent-1.pdf",
  storedAt: "Clinic cabinet A",
  createdByStaffProfileId: "sp-nurse",
  createdAt: "2026-06-01T04:00:00Z",
  updatedAt: "2026-06-01T04:00:00Z",
};

const missedDose: MedicationAdministration = {
  id: "ma-1",
  tenantId: "ten-ax",
  orderId: "mo-1",
  givenAt: "2026-12-18T08:00:00Z",
  outcome: "missed",
  note: null,
  givenByStaffProfileId: "sp-nurse",
  clientId: "4e5f6071-8293-4dae-9fc0-3b4c5d6e7f80",
  deviceId: null,
};

const mmr: Immunisation = {
  id: "im-1",
  tenantId: "ten-ax",
  learnerId: "lrn-1",
  vaccine: "MMR",
  doseNumber: 2,
  givenOn: "2021-03-10",
  source: "guardian_record",
  evidenceFileId: "file_card-1.jpg",
  recordedByStaffProfileId: "sp-nurse",
  createdAt: "2026-06-01T04:00:00Z",
};

const peanut: Allergy = {
  id: "al-1",
  tenantId: "ten-ax",
  learnerId: "lrn-1",
  allergen: "Peanut",
  allergenTags: ["peanuts"],
  severity: "anaphylaxis",
  reaction: "Swelling and breathing difficulty",
  emergencyPlanFileId: "file_plan-1.pdf",
  verifiedByStaffProfileId: "sp-nurse",
  createdAt: "2026-06-01T04:00:00Z",
  updatedAt: "2026-06-01T04:00:00Z",
};

const playground: HealthIncident = {
  id: "hi-1",
  tenantId: "ten-ax",
  campusId: "cmp-1",
  learnerId: "lrn-1",
  occurredAt: "2026-12-18T07:00:00Z",
  place: "Playground",
  description: "Fell from the slide, grazed knee",
  injury: "minor",
  emergencyEventId: null,
  clinicVisitId: "cv-1",
  guardianNotifiedAt: "2026-12-18T07:30:00Z",
  reportedByStaffProfileId: "sp-3",
  createdAt: "2026-12-18T07:10:00Z",
};

describe("health contracts accept the M61 records", () => {
  it.each<[string, { parse: (v: unknown) => unknown }, unknown]>([
    ["an open visit", ClinicVisitSchema, openVisit],
    ["a sent-home visit with notice", ClinicVisitSchema, sentHome],
    ["an inhaler order", MedicationOrderSchema, inhaler],
    ["a missed dose", MedicationAdministrationSchema, missedDose],
    [
      "a given dose",
      MedicationAdministrationSchema,
      { ...missedDose, id: "ma-2", outcome: "given" },
    ],
    ["a second MMR dose", ImmunisationSchema, mmr],
    ["a peanut anaphylaxis allergy", AllergySchema, peanut],
    ["a minor playground incident", HealthIncidentSchema, playground],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("health contracts reject unsafe records", () => {
  it.each<[string, { safeParse: (v: unknown) => { success: boolean } }, Record<string, unknown>]>([
    ["an AI summary key", ClinicVisitSchema, { ...sentHome, aiSummary: "flu" }],
    ["outcome without leftAt", ClinicVisitSchema, { ...sentHome, leftAt: null }],
    ["leftAt before arrival", ClinicVisitSchema, { ...sentHome, leftAt: "2026-12-18T04:00:00Z" }],
    [
      "a learner sent home without notice",
      ClinicVisitSchema,
      { ...sentHome, guardianNotifiedAt: null },
    ],
    ["a non-uuid clientId", ClinicVisitSchema, { ...openVisit, clientId: "local-1" }],
    [
      "updatedAt before createdAt",
      ClinicVisitSchema,
      { ...openVisit, updatedAt: "2026-12-18T04:00:00Z" },
    ],
    ["endsOn before startsOn", MedicationOrderSchema, { ...inhaler, endsOn: "2026-05-31" }],
    [
      "an unknown administration outcome",
      MedicationAdministrationSchema,
      { ...missedDose, outcome: "late" },
    ],
    ["dose 0", ImmunisationSchema, { ...mmr, doseNumber: 0 }],
    [
      "a duplicate allergen tag",
      AllergySchema,
      { ...peanut, allergenTags: ["peanuts", "peanuts"] },
    ],
    ["an unknown allergen tag", AllergySchema, { ...peanut, allergenTags: ["kiwi"] }],
    ["anaphylaxis without plan", AllergySchema, { ...peanut, emergencyPlanFileId: null }],
    [
      "a serious incident without notice",
      HealthIncidentSchema,
      { ...playground, injury: "serious", guardianNotifiedAt: null },
    ],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });

  it("accepts a staff member sent home and an uninjured incident without guardian notice", () => {
    expect(
      ClinicVisitSchema.safeParse({ ...sentHome, patientKind: "staff", guardianNotifiedAt: null })
        .success,
    ).toBe(true);
    expect(
      HealthIncidentSchema.safeParse({ ...playground, injury: "none", guardianNotifiedAt: null })
        .success,
    ).toBe(true);
  });
});

describe("health write contracts", () => {
  const { campusId, patientKind, patientRefId, arrivedAt, complaint, clientId, deviceId } =
    openVisit;
  const { leftAt, assessment, outcome, guardianNotifiedAt } = sentHome;
  const { learnerId, allergen, allergenTags, severity, reaction, emergencyPlanFileId } = peanut;
  const allergy = { allergen, allergenTags, severity, reaction, emergencyPlanFileId };

  it.each([
    [
      ClinicVisitOpenInputSchema,
      { campusId, patientKind, patientRefId, arrivedAt, complaint, clientId, deviceId },
    ],
    [ClinicVisitCloseInputSchema, { leftAt, assessment, outcome, guardianNotifiedAt }],
    [
      MedicationAdministrationInputSchema,
      {
        orderId: missedDose.orderId,
        givenAt: missedDose.givenAt,
        outcome: missedDose.outcome,
        note: missedDose.note,
        clientId: missedDose.clientId,
        deviceId: missedDose.deviceId,
      },
    ],
    [AllergyInputSchema, { ...allergy, learnerId }],
    [AllergyUpdateInputSchema, allergy],
    [
      ImmunisationInputSchema,
      {
        learnerId: mmr.learnerId,
        vaccine: mmr.vaccine,
        doseNumber: mmr.doseNumber,
        givenOn: mmr.givenOn,
        source: mmr.source,
        evidenceFileId: mmr.evidenceFileId,
      },
    ],
    [
      HealthIncidentInputSchema,
      {
        campusId: playground.campusId,
        learnerId: playground.learnerId,
        occurredAt: playground.occurredAt,
        place: playground.place,
        description: playground.description,
        injury: playground.injury,
        emergencyEventId: playground.emergencyEventId,
        clinicVisitId: playground.clinicVisitId,
        guardianNotifiedAt: playground.guardianNotifiedAt,
      },
    ],
  ] as const)("accepts the write fields only", (schema, input) => {
    expect(schema.parse(input)).toEqual(input);
    expect(schema.safeParse({ ...input, id: "server-field" }).success).toBe(false);
  });

  it("checks allergy refinements on create and update", () => {
    expect(
      AllergyInputSchema.safeParse({ ...allergy, learnerId, emergencyPlanFileId: null }).success,
    ).toBe(false);
    expect(
      AllergyUpdateInputSchema.safeParse({ ...allergy, allergenTags: ["peanuts", "peanuts"] })
        .success,
    ).toBe(false);
    expect(
      AllergyUpdateInputSchema.safeParse({ ...allergy, emergencyPlanFileId: "s3://plans/file" })
        .success,
    ).toBe(false);
  });
});

it("validates opaque health file uploads and completed metadata", () => {
  const input = {
    purpose: "allergy_plan",
    learnerId: "learner-1",
    contentType: "application/pdf",
    sizeBytes: 12,
    sha256: "a".repeat(64),
  };
  expect(HealthFileUploadRequestSchema.parse(input)).toEqual(input);
  expect(
    HealthFileUploadRequestSchema.parse({ ...input, purpose: "medication_consent" }).purpose,
  ).toBe("medication_consent");
  for (const extra of [{ fileName: "private" }, { sizeBytes: 0 }, { sha256: "A".repeat(64) }]) {
    expect(HealthFileUploadRequestSchema.safeParse({ ...input, ...extra }).success).toBe(false);
  }
  const { sha256, ...metadata } = input;
  expect(sha256).toHaveLength(64);
  const row = {
    ...metadata,
    id: "file-1",
    tenantId: "tenant-1",
    uploadedByStaffProfileId: "staff-1",
    completedAt: "2026-12-18T00:00:00Z",
  };
  expect(HealthFileSchema.parse(row)).toEqual(row);
  expect(HealthFileSchema.safeParse({ ...row, storageKey: "private" }).success).toBe(false);
  expect(
    HealthFileUploadSchema.parse({
      fileId: row.id,
      upload: {
        url: "https://storage.invalid/m61/uploads/token",
        fields: {},
        expiresAt: row.completedAt,
      },
    }).fileId,
  ).toBe(row.id);
});

it("requires consent and valid dates for medication orders", () => {
  const input = {
    learnerId: inhaler.learnerId,
    name: inhaler.name,
    dose: inhaler.dose,
    route: inhaler.route,
    schedule: inhaler.schedule,
    instructions: inhaler.instructions,
    startsOn: inhaler.startsOn,
    endsOn: null,
    consentFileId: inhaler.consentFileId,
    storedAt: inhaler.storedAt,
  };
  expect(MedicationOrderInputSchema.parse(input)).toEqual(input);
  for (const invalid of [
    { consentFileId: null },
    { consentFileId: undefined },
    { endsOn: "2026-05-31" },
    { name: "" },
    { id: "server-field" },
  ]) {
    expect(MedicationOrderInputSchema.safeParse({ ...input, ...invalid }).success).toBe(false);
  }
  expect(MedicationOrderEndInputSchema.parse({ endsOn: "2026-06-01" })).toEqual({
    endsOn: "2026-06-01",
  });
  expect(MedicationOrderEndInputSchema.safeParse({ endsOn: null }).success).toBe(false);
});
