import { describe, expect, it } from "vitest";
import {
  BehaviourIncidentEscalateInputSchema,
  BehaviourIncidentInputSchema,
  BehaviourPointInputSchema,
  RiskSignalSettingInputSchema,
  WellbeingFileSchema,
  WellbeingFileUploadRequestSchema,
  WellbeingFileUploadSchema,
  SafeguardingCaseUpdateInputSchema,
  BehaviourIncidentSchema,
  BehaviourPointSchema,
  CounsellingSessionSchema,
  RiskSignalSchema,
  SafeguardingCaseSchema,
  SafeguardingChronologyEntrySchema,
  type BehaviourIncident,
  type BehaviourPoint,
  type CounsellingSession,
  type RiskSignal,
  type SafeguardingCase,
  type SafeguardingChronologyEntry,
} from "./wellbeing";

type Schema = { parse: (v: unknown) => unknown; safeParse: (v: unknown) => { success: boolean } };

const plusFive: BehaviourPoint = {
  id: "bp-1",
  tenantId: "ten-ax",
  learnerId: "lrn-1",
  kind: "positive",
  category: "Helping others",
  points: 5,
  awardedAt: "2026-12-18T06:00:00Z",
  awardedByStaffProfileId: "sp-1",
  note: null,
  clientId: "5f607182-93a4-4ebf-80d1-4c5d6e7f8091",
  deviceId: "dev-tab-2",
};
const minusTwo: BehaviourPoint = {
  ...plusFive,
  id: "bp-2",
  kind: "negative",
  category: "Late",
  points: -2,
};

const highIncident: BehaviourIncident = {
  id: "bi-1",
  tenantId: "ten-ax",
  learnerIds: ["lrn-1", "lrn-2"],
  occurredAt: "2026-12-18T07:00:00Z",
  place: "Corridor B",
  severity: "high",
  narrative: "Fight between two learners after lunch",
  actionTaken: "Separated, both seen by the head of year",
  guardianNotifiedAt: "2026-12-18T08:00:00Z",
  escalatedCaseId: null,
  reportedByStaffProfileId: "sp-1",
  createdAt: "2026-12-18T07:15:00Z",
  updatedAt: "2026-12-18T08:00:00Z",
};

const onlineSession: CounsellingSession = {
  id: "cs-1",
  tenantId: "ten-ax",
  learnerId: "lrn-1",
  counsellorStaffProfileId: "sp-counsellor",
  startsAt: "2026-12-18T09:00:00Z",
  durationMinutes: 45,
  mode: "online",
  notes: "Exam stress; agreed a revision plan",
  followUpOn: "2027-01-08",
  createdAt: "2026-12-18T09:50:00Z",
  updatedAt: "2026-12-18T09:50:00Z",
};

const referral: SafeguardingCase = {
  id: "sg-1",
  tenantId: "ten-ax",
  learnerId: "lrn-3",
  category: "neglect",
  level: "referral",
  status: "open",
  leadStaffProfileId: "sp-dsl",
  openedAt: "2026-11-02T04:00:00Z",
  closedAt: null,
  externalReferenceLast4: "7Q21",
  createdAt: "2026-11-02T04:00:00Z",
  updatedAt: "2026-11-20T04:00:00Z",
};
const closedConcern: SafeguardingCase = {
  ...referral,
  id: "sg-2",
  category: "online",
  level: "concern",
  status: "closed",
  closedAt: "2026-11-30T04:00:00Z",
  externalReferenceLast4: null,
};

const chronology: SafeguardingChronologyEntry = {
  id: "sc-1",
  tenantId: "ten-ax",
  caseId: "sg-1",
  at: "2026-11-02T04:00:00Z",
  kind: "referral",
  text: "Referred to the local children's services team",
  authorStaffProfileId: "sp-dsl",
};

const pendingSignal: RiskSignal = {
  id: "rs-1",
  tenantId: "ten-ax",
  learnerId: "lrn-1",
  aiGenerated: true,
  level: "watch",
  reasons: [
    "Attendance fell from 96% to 81% in four weeks",
    "Three negative behaviour entries this fortnight",
  ],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt: "2026-12-18T02:00:00Z",
};
const dismissed: RiskSignal = {
  ...pendingSignal,
  id: "rs-2",
  decision: "dismissed",
  decidedByStaffProfileId: "sp-dsl",
  decidedAt: "2026-12-18T05:00:00Z",
};

describe("wellbeing contracts accept the M62 records", () => {
  it.each<[string, Schema, unknown]>([
    ["+5 points", BehaviourPointSchema, plusFive],
    ["−2 points", BehaviourPointSchema, minusTwo],
    ["a high incident with two learners and notice", BehaviourIncidentSchema, highIncident],
    ["an online session", CounsellingSessionSchema, onlineSession],
    ["an open referral case", SafeguardingCaseSchema, referral],
    ["a closed concern", SafeguardingCaseSchema, closedConcern],
    ["a chronology entry", SafeguardingChronologyEntrySchema, chronology],
    ["a pending signal", RiskSignalSchema, pendingSignal],
    ["a dismissed signal", RiskSignalSchema, dismissed],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("wellbeing contracts reject unsafe records", () => {
  it.each<[string, Schema, Record<string, unknown>]>([
    ["extra keys", CounsellingSessionSchema, { ...onlineSession, aiSummary: "stress" }],
    ["0 points", BehaviourPointSchema, { ...plusFive, points: 0 }],
    ["+5 on a negative kind", BehaviourPointSchema, { ...minusTwo, points: 5 }],
    ["−2 on a positive kind", BehaviourPointSchema, { ...plusFive, points: -2 }],
    ["a non-uuid clientId", BehaviourPointSchema, { ...plusFive, clientId: "local-1" }],
    [
      "duplicate learners",
      BehaviourIncidentSchema,
      { ...highIncident, learnerIds: ["lrn-1", "lrn-1"] },
    ],
    [
      "a high incident without notice",
      BehaviourIncidentSchema,
      { ...highIncident, guardianNotifiedAt: null },
    ],
    [
      "updatedAt before createdAt",
      BehaviourIncidentSchema,
      { ...highIncident, updatedAt: "2026-12-18T07:00:00Z" },
    ],
    ["a 200-minute session", CounsellingSessionSchema, { ...onlineSession, durationMinutes: 200 }],
    ["closed without closedAt", SafeguardingCaseSchema, { ...closedConcern, closedAt: null }],
    [
      "open with closedAt",
      SafeguardingCaseSchema,
      { ...referral, closedAt: "2026-11-30T04:00:00Z" },
    ],
    [
      "a full external reference",
      SafeguardingCaseSchema,
      { ...referral, externalReferenceLast4: "CS-2026-004417" },
    ],
    ["an empty chronology entry", SafeguardingChronologyEntrySchema, { ...chronology, text: " " }],
    ["6 reasons", RiskSignalSchema, { ...pendingSignal, reasons: ["a", "b", "c", "d", "e", "f"] }],
    [
      "a decided signal without decider",
      RiskSignalSchema,
      { ...dismissed, decidedByStaffProfileId: null },
    ],
    ["aiGenerated false", RiskSignalSchema, { ...pendingSignal, aiGenerated: false }],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

it("enforces strict write inputs and the privacy assessment rule", () => {
  expect(BehaviourPointInputSchema.safeParse(plusFive).success).toBe(false);
  expect(BehaviourIncidentInputSchema.safeParse(highIncident).success).toBe(false);
  expect(SafeguardingCaseUpdateInputSchema.safeParse({}).success).toBe(false);
  expect(RiskSignalSettingInputSchema.safeParse({ enabled: true, piaFileId: null }).success).toBe(
    false,
  );
  expect(
    RiskSignalSettingInputSchema.safeParse({ enabled: true, piaFileId: "pia-1" }).success,
  ).toBe(true);
});

it("accepts only safeguarding case input when escalating an incident", () => {
  const input = {
    learnerId: "lrn-1",
    category: "other",
    level: "concern",
    externalReferenceLast4: null,
  };
  expect(BehaviourIncidentEscalateInputSchema.parse(input)).toEqual(input);
  expect(
    BehaviourIncidentEscalateInputSchema.safeParse({ ...input, narrative: "private" }).success,
  ).toBe(false);
});


it("validates PIA upload metadata without learner details", () => {
  const input = {
    purpose: "pia",
    contentType: "application/pdf",
    sizeBytes: 3,
    sha256: "a".repeat(64),
  };
  expect(WellbeingFileUploadRequestSchema.safeParse(input).success).toBe(true);
  for (const invalid of [
    { ...input, purpose: "allergy_plan" },
    { ...input, learnerId: "learner-1" },
    { ...input, sizeBytes: 0 },
    { ...input, sha256: "invalid" },
  ])
    expect(WellbeingFileUploadRequestSchema.safeParse(invalid).success).toBe(false);
  expect(
    WellbeingFileSchema.safeParse({
      purpose: input.purpose,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
      id: "pia-1",
      tenantId: "tenant-1",
      uploadedByStaffProfileId: "staff-1",
      completedAt: "2026-12-18T06:00:00Z",
    }).success,
  ).toBe(true);
  expect(
    WellbeingFileUploadSchema.safeParse({
      fileId: "pia-1",
      upload: {
        url: "https://example.test/upload",
        fields: { key: "pia-1" },
        expiresAt: "2026-12-18T06:00:00Z",
      },
    }).success,
  ).toBe(true);
});
