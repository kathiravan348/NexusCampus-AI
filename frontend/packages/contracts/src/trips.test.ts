import { describe, expect, it } from "vitest";
import {
  RiskAssessmentSchema,
  TripAiDraftSchema,
  TripConsentSchema,
  TripMedicalSummarySchema,
  TripConsentFileSchema,
  TripConsentFileUploadRequestSchema,
  TripConsentFileUploadSchema,
  TripPaymentSchema,
  TripRefundRunSchema,
  TripRollCallSchema,
  TripSchema,
  TripVersionSchema,
  type RiskAssessment,
  type Trip,
  type TripAiDraft,
  type TripConsent,
  type TripPayment,
  type TripRollCall,
  type TripVersion,
} from "./trips";

type Schema = { parse: (v: unknown) => unknown; safeParse: (v: unknown) => { success: boolean } };

it("validates the bounded and strict medical summary", () => {
  const allergy = { allergen: "Pollen", severity: "mild", reaction: null };
  const medication = {
    name: "Sample medicine",
    dose: "One tablet",
    route: "oral",
    schedule: "daily",
    instructions: "With water",
  };
  const row = {
    tripId: "trip",
    learnerId: "learner",
    availableFrom: "2026-11-01",
    availableTo: "2026-11-02",
    allergies: [allergy],
    medications: [medication],
  };
  expect(TripMedicalSummarySchema.parse(row)).toEqual(row);
  for (const invalid of [
    { ...row, tenantId: "tenant" },
    { ...row, allergies: Array(21).fill(allergy) },
    { ...row, medications: Array(21).fill(medication) },
    { ...row, allergies: [{ ...allergy, id: "private" }] },
  ]) {
    expect(TripMedicalSummarySchema.safeParse(invalid).success).toBe(false);
  }
});

const trip: Trip = {
  id: "tp-1",
  tenantId: "ten-ax",
  campusId: "cmp-1",
  title: "Grade 7 science museum visit",
  leaderStaffProfileId: "sp-lead",
  staffStaffProfileIds: ["sp-2", "sp-3"],
  learnerIds: ["lrn-1", "lrn-2", "lrn-3"],
  currentVersion: 2,
  status: "open_for_consent",
  createdAt: "2026-11-01T04:00:00Z",
  updatedAt: "2026-11-10T04:00:00Z",
};

const v1: TripVersion = {
  id: "tv-1",
  tenantId: "ten-ax",
  tripId: "tp-1",
  version: 1,
  departsAt: "2027-01-15T03:00:00Z",
  returnsAt: "2027-01-15T10:30:00Z",
  destination: "Regional Science Centre",
  itinerary: [
    { at: "2027-01-15T03:00:00Z", place: "School gate", activity: "Board the bus" },
    { at: "2027-01-15T04:00:00Z", place: "Science Centre", activity: "Guided tour" },
  ],
  overnight: false,
  costPerLearner: 45_000,
  currency: "INR",
  changeSummary: null,
  createdAt: "2026-11-01T04:00:00Z",
};
const v2: TripVersion = {
  ...v1,
  id: "tv-2",
  version: 2,
  costPerLearner: 50_000,
  changeSummary: "Planetarium show added; cost up by ₹50",
  createdAt: "2026-11-10T04:00:00Z",
};

const hazard = {
  hazard: "Crossing the main road",
  likelihood: 2,
  severity: 4,
  controls: "Staff at front and back, use the crossing",
};

const assessment: RiskAssessment = {
  id: "ra-1",
  tenantId: "ten-ax",
  tripVersionId: "tv-2",
  hazards: [hazard],
  aiDraftId: "td-1",
  approvedByStaffProfileId: "sp-head",
  approvedAt: "2026-11-11T04:00:00Z",
  createdAt: "2026-11-10T05:00:00Z",
};

const draft: TripAiDraft = {
  id: "td-1",
  tenantId: "ten-ax",
  tripVersionId: "tv-2",
  aiGenerated: true,
  hazards: [hazard],
  reasons: ["The itinerary crosses a main road on foot"],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt: "2026-11-10T04:30:00Z",
};

const consent: TripConsent = {
  id: "tc-1",
  tenantId: "ten-ax",
  tripId: "tp-1",
  tripVersion: 2,
  learnerId: "lrn-1",
  guardianPersonId: "gdn-1",
  decision: "given",
  medicalNoteShared: true,
  at: "2026-11-12T15:00:00Z",
  signatureMethod: "portal_click",
  paperFileId: null,
};

const walletPayment: TripPayment = {
  id: "py-1",
  tenantId: "ten-ax",
  tripId: "tp-1",
  learnerId: "lrn-1",
  amount: 50_000,
  currency: "INR",
  method: "wallet",
  walletEntryId: "we-12",
  providerReference: null,
  waivedByStaffProfileId: null,
  at: "2026-11-12T15:05:00Z",
};

const rollCall: TripRollCall = {
  id: "trc-1",
  tenantId: "ten-ax",
  tripId: "tp-1",
  point: "Science Centre entrance",
  takenAt: "2027-01-15T04:00:00Z",
  takenByStaffProfileId: "sp-lead",
  marks: [
    { learnerId: "lrn-1", status: "present" },
    { learnerId: "lrn-2", status: "missing" },
  ],
  clientId: "1b2c3d4e-5f60-4a8b-ad9e-08192a3b4c5d",
  deviceId: "dev-lead",
};

describe("trips contracts accept the M66 records", () => {
  it.each<[string, Schema, unknown]>([
    ["a day trip", TripSchema, trip],
    ["version 1", TripVersionSchema, v1],
    ["a changed version 2", TripVersionSchema, v2],
    ["an approved assessment", RiskAssessmentSchema, assessment],
    ["a pending AI draft", TripAiDraftSchema, draft],
    ["a portal consent", TripConsentSchema, consent],
    [
      "a withdrawal",
      TripConsentSchema,
      { ...consent, id: "tc-2", decision: "withdrawn", at: "2026-11-20T09:00:00Z" },
    ],
    [
      "a paper consent",
      TripConsentSchema,
      {
        ...consent,
        id: "tc-3",
        learnerId: "lrn-2",
        guardianPersonId: "gdn-2",
        signatureMethod: "paper_scan",
        paperFileId: "file_consent-2.pdf",
      },
    ],
    ["a wallet payment", TripPaymentSchema, walletPayment],
    [
      "a waived payment",
      TripPaymentSchema,
      {
        ...walletPayment,
        id: "py-2",
        learnerId: "lrn-3",
        method: "waived",
        walletEntryId: null,
        waivedByStaffProfileId: "sp-head",
      },
    ],
    ["a roll call with a missing learner", TripRollCallSchema, rollCall],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("trips contracts reject unsafe records", () => {
  it.each<[string, Schema, Record<string, unknown>]>([
    ["extra keys", TripSchema, { ...trip, budget: 1 }],
    ["the leader also in staff", TripSchema, { ...trip, staffStaffProfileIds: ["sp-lead"] }],
    ["duplicate learners", TripSchema, { ...trip, learnerIds: ["lrn-1", "lrn-1"] }],
    ["returnsAt before departsAt", TripVersionSchema, { ...v1, returnsAt: "2027-01-15T02:00:00Z" }],
    [
      "an itinerary going backwards",
      TripVersionSchema,
      { ...v1, itinerary: [...v1.itinerary].reverse() },
    ],
    ["v2 without summary", TripVersionSchema, { ...v2, changeSummary: null }],
    ["v1 with a summary", TripVersionSchema, { ...v1, changeSummary: "x" }],
    [
      "likelihood 6",
      RiskAssessmentSchema,
      { ...assessment, hazards: [{ ...hazard, likelihood: 6 }] },
    ],
    ["an approver without time", RiskAssessmentSchema, { ...assessment, approvedAt: null }],
    [
      "a paper consent without file",
      TripConsentSchema,
      { ...consent, signatureMethod: "paper_scan" },
    ],
    [
      "a waived payment with an entry",
      TripPaymentSchema,
      { ...walletPayment, method: "waived", waivedByStaffProfileId: "sp-head" },
    ],
    ["amount 0", TripPaymentSchema, { ...walletPayment, amount: 0 }],
    [
      "duplicate roll-call learners",
      TripRollCallSchema,
      { ...rollCall, marks: [rollCall.marks[0], rollCall.marks[0]] },
    ],
    ["a non-uuid clientId", TripRollCallSchema, { ...rollCall, clientId: "local-1" }],
    ["aiGenerated false", TripAiDraftSchema, { ...draft, aiGenerated: false }],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

it("validates strict input contracts", async () => {
  const {
    TripInputSchema,
    TripVersionInputSchema,
    TripAiDraftDecisionInputSchema,
    TripConsentInputSchema,
    TripPaymentInputSchema,
    TripRollCallInputSchema,
  } = await import("./trips");
  expect(TripInputSchema.safeParse(trip).success).toBe(false);
  expect(TripVersionInputSchema.safeParse(v1).success).toBe(false);
  expect(TripAiDraftDecisionInputSchema.safeParse({ decision: "edited" }).success).toBe(false);
  expect(
    TripAiDraftDecisionInputSchema.safeParse({ decision: "edited", hazards: [hazard] }).success,
  ).toBe(true);
  expect(TripConsentInputSchema.safeParse(consent).success).toBe(false);
  expect(
    TripPaymentInputSchema.safeParse({
      tripId: "trip",
      learnerId: "learner",
      method: "online",
      providerReference: null,
    }).success,
  ).toBe(false);
  expect(
    TripRollCallInputSchema.safeParse({
      tripId: "trip",
      point: "Gate",
      takenAt: v1.departsAt,
      marks: [{ learnerId: "learner", status: "present" }],
      clientId: crypto.randomUUID(),
      deviceId: null,
    }).success,
  ).toBe(false);
});

it("validates consent upload metadata without exposing storage details", () => {
  const body = {
    tripId: trip.id,
    learnerId: consent.learnerId,
    contentType: "application/pdf",
    sizeBytes: 1024,
    sha256: "a".repeat(64),
  };
  expect(TripConsentFileUploadRequestSchema.parse(body)).toEqual(body);
  for (const extra of [
    { name: "private.pdf" },
    { contentType: "image/webp" },
    { sizeBytes: 0 },
    { sizeBytes: 10 * 1024 * 1024 + 1 },
    { sha256: "A".repeat(64) },
  ]) {
    expect(TripConsentFileUploadRequestSchema.safeParse({ ...body, ...extra }).success).toBe(false);
  }
  const row = {
    tripId: body.tripId,
    learnerId: body.learnerId,
    contentType: body.contentType,
    sizeBytes: body.sizeBytes,
    id: "file-1",
    tenantId: trip.tenantId,
    uploadedByStaffProfileId: trip.leaderStaffProfileId,
    completedAt: trip.createdAt,
  };
  expect(TripConsentFileSchema.parse(row)).toEqual(row);
  expect(TripConsentFileSchema.safeParse({ ...row, storageKey: "t/secret" }).success).toBe(false);
  const upload = {
    fileId: row.id,
    upload: {
      url: "https://storage.invalid/m66/uploads/token",
      fields: { "Content-Type": body.contentType },
      expiresAt: trip.createdAt,
    },
  };
  expect(TripConsentFileUploadSchema.parse(upload)).toEqual(upload);
});

it("validates a strict refund run", () => {
  const refund = {
    id: "refund-1",
    tenantId: "tenant-1",
    tripId: "trip-1",
    tripPaymentId: "payment-1",
    learnerId: "learner-1",
    amount: 100,
    currency: "INR",
    walletEntryId: "entry-1",
    recordedByStaffProfileId: "staff-1",
    at: "2026-12-22T06:00:00Z",
  };
  const run = { tripId: "trip-1", refunds: [refund], otherPaymentCount: 1 };
  expect(TripRefundRunSchema.parse(run)).toEqual(run);
  expect(TripRefundRunSchema.safeParse({ ...run, refunds: [] }).success).toBe(true);
  for (const change of [{ amount: 0 }, { walletEntryId: null }, { learnerName: "Name" }])
    expect(
      TripRefundRunSchema.safeParse({ ...run, refunds: [{ ...refund, ...change }] }).success,
    ).toBe(false);
  expect(TripRefundRunSchema.safeParse({ ...run, otherPaymentCount: -1 }).success).toBe(false);
});
