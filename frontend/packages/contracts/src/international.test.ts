import { describe, expect, it } from "vitest";
import {
  CreditTransferDecisionInputSchema,
  CreditTransferRequestInputSchema,
  InternationalFileUploadRequestSchema,
  InternationalFileUploadSchema,
  InternationalFileSchema,
  InternationalProfileInputSchema,
  InternationalProfilePatchSchema,
  VisaRecordPatchSchema,
  MobilityChecklistDecisionInputSchema,
} from "./international-inputs";
import {
  CreditTransferSchema,
  ExchangeAgreementSchema,
  ExchangeEnrolmentSchema,
  InternationalProfileSchema,
  MobilityChecklistSchema,
  VisaRecordSchema,
  type CreditTransfer,
  type ExchangeAgreement,
  type ExchangeEnrolment,
  type InternationalProfile,
  type MobilityChecklist,
  type VisaRecord,
} from "./international";

type Schema = { parse: (v: unknown) => unknown; safeParse: (v: unknown) => { success: boolean } };

const profile: InternationalProfile = {
  id: "ip-1",
  tenantId: "ten-hm",
  learnerId: "lrn-21",
  nationality: "KE",
  secondNationality: "GB",
  passportLast4: "7K42",
  passportExpiresOn: "2031-03-14",
  passportFileIds: ["file_passport-lrn-21.pdf"],
  sponsor: "scholarship",
  arrivalOn: "2026-07-28",
  createdAt: "2026-06-01T04:00:00Z",
  updatedAt: "2026-07-28T04:00:00Z",
};

const grantedVisa: VisaRecord = {
  id: "vs-1",
  tenantId: "ten-hm",
  learnerId: "lrn-21",
  country: "IN",
  kind: "student",
  referenceLast4: "0931",
  status: "granted",
  issuedOn: "2026-07-01",
  expiresOn: "2030-06-30",
  conditions: "Register with the local foreigners office within 14 days of arrival.",
  fileIds: ["file_visa-lrn-21.pdf"],
  createdAt: "2026-06-05T04:00:00Z",
  updatedAt: "2026-07-01T04:00:00Z",
};

const agreement: ExchangeAgreement = {
  id: "xa-1",
  tenantId: "ten-hm",
  partnerName: "Universität Freiburg",
  partnerCountry: "DE",
  direction: "both",
  startsOn: "2026-09-01",
  endsOn: "2031-08-31",
  seatsPerYear: 6,
  creditSystem: "ects",
  status: "active",
  createdAt: "2026-05-10T04:00:00Z",
};

const enrolment: ExchangeEnrolment = {
  id: "xe-1",
  tenantId: "ten-hm",
  agreementId: "xa-1",
  learnerId: "lrn-5",
  direction: "outbound",
  term: "Winter semester 2027",
  status: "accepted",
  createdAt: "2026-11-01T04:00:00Z",
  updatedAt: "2026-12-01T04:00:00Z",
};

const approved: CreditTransfer = {
  id: "ct-1",
  tenantId: "ten-hm",
  learnerId: "lrn-5",
  exchangeEnrolmentId: "xe-1",
  externalInstitution: "Universität Freiburg",
  externalCourse: "Distributed systems",
  externalCredits: 6,
  mappedCourseId: "crs-cs-402",
  grantedCredits: 4,
  status: "approved",
  decidedByStaffProfileId: "sp-dean",
  decidedAt: "2028-03-10T04:00:00Z",
  reason: null,
  evidenceFileIds: ["file_transcript-lrn-5.pdf"],
  createdAt: "2028-03-01T04:00:00Z",
};

const checklist: MobilityChecklist = {
  id: "mc-1",
  tenantId: "ten-hm",
  learnerId: "lrn-5",
  destinationCountry: "DE",
  aiGenerated: true,
  items: [
    { document: "Letter of admission", why: "The visa application asks for it." },
    { document: "Proof of funds", why: "A blocked account or scholarship letter is needed." },
  ],
  reasons: ["Outbound exchange to Germany for one semester"],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt: "2026-12-02T04:00:00Z",
};

describe("international contracts accept the M69 records", () => {
  it.each<[string, Schema, unknown]>([
    ["a scholarship learner with a second nationality", InternationalProfileSchema, profile],
    ["a granted student visa", VisaRecordSchema, grantedVisa],
    [
      "a planned visa",
      VisaRecordSchema,
      { ...grantedVisa, id: "vs-2", status: "planned", issuedOn: null, expiresOn: null },
    ],
    ["an active ECTS agreement", ExchangeAgreementSchema, agreement],
    ["an outbound enrolment", ExchangeEnrolmentSchema, enrolment],
    ["an approved credit transfer", CreditTransferSchema, approved],
    [
      "a rejected credit transfer",
      CreditTransferSchema,
      {
        ...approved,
        id: "ct-2",
        externalCourse: "German for beginners",
        mappedCourseId: null,
        grantedCredits: null,
        status: "rejected",
        reason: "No matching course in the programme.",
      },
    ],
    ["a pending checklist", MobilityChecklistSchema, checklist],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("international contracts reject unsafe records", () => {
  it.each<[string, Schema, Record<string, unknown>]>([
    ["a full passport number", InternationalProfileSchema, { ...profile, passportNumber: "X" }],
    [
      "a 6-character passport tail",
      InternationalProfileSchema,
      { ...profile, passportLast4: "A17K42" },
    ],
    [
      "second nationality equal",
      InternationalProfileSchema,
      { ...profile, secondNationality: "KE" },
    ],
    ["a granted visa without dates", VisaRecordSchema, { ...grantedVisa, issuedOn: null }],
    ["expiresOn before issuedOn", VisaRecordSchema, { ...grantedVisa, expiresOn: "2026-06-30" }],
    ["an agreement ending first", ExchangeAgreementSchema, { ...agreement, endsOn: "2026-08-31" }],
    ["2.3 credits", CreditTransferSchema, { ...approved, externalCredits: 2.3 }],
    ["approved without credits", CreditTransferSchema, { ...approved, grantedCredits: null }],
    [
      "rejected without reason",
      CreditTransferSchema,
      { ...approved, status: "rejected", grantedCredits: null },
    ],
    [
      "decided without decider",
      CreditTransferSchema,
      { ...approved, decidedByStaffProfileId: null },
    ],
    [
      "duplicate checklist documents",
      MobilityChecklistSchema,
      { ...checklist, items: [checklist.items[0], checklist.items[0]] },
    ],
    ["aiGenerated false", MobilityChecklistSchema, { ...checklist, aiGenerated: false }],
    ["a both-way enrolment", ExchangeEnrolmentSchema, { ...enrolment, direction: "both" }],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

it("validates strict write inputs", () => {
  const { id, tenantId, passportFileIds, createdAt, updatedAt, ...body } = profile;
  expect(InternationalProfileInputSchema.parse(body)).toEqual(body);
  expect(
    InternationalProfileInputSchema.safeParse({ ...body, passportLast4: "123456789" }).success,
  ).toBe(false);
  expect(
    InternationalProfileInputSchema.safeParse({
      ...body,
      id,
      tenantId,
      passportFileIds,
      createdAt,
      updatedAt,
    }).success,
  ).toBe(false);
  expect(InternationalProfilePatchSchema.safeParse({}).success).toBe(false);
  expect(VisaRecordPatchSchema.safeParse({ referenceLast4: "123456789" }).success).toBe(false);
  expect(
    CreditTransferDecisionInputSchema.safeParse({
      decision: "rejected",
      grantedCredits: null,
      mappedCourseId: null,
      reason: null,
    }).success,
  ).toBe(false);
  expect(MobilityChecklistDecisionInputSchema.safeParse({ decision: "pending" }).success).toBe(
    false,
  );
});

it("validates international file metadata and unique transfer evidence", () => {
  const upload = {
    purpose: "passport",
    learnerId: profile.learnerId,
    contentType: "application/pdf",
    sizeBytes: 4,
    sha256: "a".repeat(64),
  };
  expect(InternationalFileUploadRequestSchema.parse(upload)).toEqual(upload);
  expect(
    InternationalFileUploadRequestSchema.safeParse({ ...upload, filename: "private.pdf" }).success,
  ).toBe(false);
  expect(InternationalFileUploadRequestSchema.safeParse({ ...upload, sizeBytes: 0 }).success).toBe(
    false,
  );
  expect(
    InternationalFileUploadRequestSchema.safeParse({ ...upload, sha256: "A".repeat(64) }).success,
  ).toBe(false);
  const { sha256, ...metadata } = upload;
  const file = {
    ...metadata,
    id: "file-1",
    tenantId: profile.tenantId,
    uploadedByStaffProfileId: "staff-1",
    completedAt: profile.createdAt,
  };
  expect(InternationalFileSchema.parse(file)).toEqual(file);
  expect(InternationalFileSchema.safeParse({ ...file, sha256 }).success).toBe(false);
  const signed = {
    fileId: file.id,
    upload: {
      url: "https://storage.invalid/upload/token",
      fields: {},
      expiresAt: profile.createdAt,
    },
  };
  expect(InternationalFileUploadSchema.parse(signed)).toEqual(signed);
  const transfer = {
    learnerId: approved.learnerId,
    exchangeEnrolmentId: approved.exchangeEnrolmentId,
    externalInstitution: approved.externalInstitution,
    externalCourse: approved.externalCourse,
    externalCredits: approved.externalCredits,
    mappedCourseId: approved.mappedCourseId,
    evidenceFileIds: ["file-1", "file-2"],
  };
  expect(CreditTransferRequestInputSchema.parse(transfer)).toEqual(transfer);
  expect(
    CreditTransferRequestInputSchema.safeParse({
      ...transfer,
      evidenceFileIds: ["file-1", "file-1"],
    }).success,
  ).toBe(false);
  expect(
    CreditTransferRequestInputSchema.safeParse({ ...transfer, evidenceFileIds: [] }).success,
  ).toBe(false);
});
