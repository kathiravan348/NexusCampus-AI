import { describe, expect, it } from "vitest";
import {
  type AidApplication,
  type AidApplicationDecisionInput,
  AidApplicationDecisionInputSchema,
  type AidApplicationInput,
  AidApplicationInputSchema,
  AidApplicationSchema,
  type AidMatchDecisionInput,
  AidMatchDecisionInputSchema,
  type AidMeansTest,
  AidMeansTestSchema,
  type AidProgramme,
  AidProgrammeSchema,
  type AidSponsor,
  AidSponsorSchema,
} from "./index";

const createdAt = "2026-12-06T00:00:00Z";
const submittedAt = "2026-12-06T09:00:00Z";
const updatedAt = "2026-12-07T00:00:00Z";
const tenantRecord = { tenantId: "tenant-demo", createdAt, updatedAt };
const fileIds = Array.from({ length: 10 }, (_, index) => `file-${index + 1}`);

const sponsor: AidSponsor = {
  ...tenantRecord,
  id: "sponsor-demo",
  name: "Community Learning Trust",
  kind: "ngo",
  externalRef: "REF-01",
  contactEmail: "aid@example.org",
  active: true,
};

const programme: AidProgramme = {
  ...tenantRecord,
  id: "programme-demo",
  institutionId: "institution-demo",
  code: "AID-26",
  name: "Community Study Grant",
  sponsorId: sponsor.id,
  kind: "need_based",
  currency: "INR",
  maxAwardAmount: 100_000,
  budgetAmount: 500_000,
  opensOn: "2026-12-06",
  closesOn: "2026-12-31",
  meansTested: true,
  renewal: { minGpa: 8.35, minAttendancePercent: 90 },
  active: true,
};

const draft: AidApplication = {
  ...tenantRecord,
  id: "application-demo",
  programmeId: programme.id,
  learnerId: "learner-demo",
  academicYearId: "year-demo",
  status: "draft",
  statement: null,
  documentFileIds: [],
  submittedAt: null,
  decidedByStaffProfileId: null,
  decidedAt: null,
  decisionNote: null,
};
const submitted: AidApplication = { ...draft, status: "submitted", submittedAt };
const approved: AidApplication = {
  ...submitted,
  status: "approved",
  decidedByStaffProfileId: "staff-demo",
  decidedAt: updatedAt,
};
const rejected: AidApplication = {
  ...approved,
  status: "rejected",
  decisionNote: "Evidence did not meet the published criteria.",
};

const meansTest: AidMeansTest = {
  ...tenantRecord,
  id: "means-test-demo",
  applicationId: submitted.id,
  currency: programme.currency,
  householdSize: 4,
  annualHouseholdIncome: 20_000_000,
  dependants: 3,
  incomeBand: "lower_middle",
  evidenceFileIds: fileIds,
  assessedByStaffProfileId: "staff-demo",
  assessedAt: updatedAt,
};

describe("AidSponsorSchema", () => {
  it("accepts an external sponsor and trims names and references", () => {
    expect(
      AidSponsorSchema.parse({ ...sponsor, name: ` ${sponsor.name} `, externalRef: " REF-01 " }),
    ).toEqual(sponsor);
  });
});

describe("AidProgrammeSchema", () => {
  it("accepts a sponsored programme with renewal criteria", () => {
    expect(AidProgrammeSchema.parse(programme)).toEqual(programme);
  });

  it("accepts an institution-funded programme across the tenant without renewal criteria", () => {
    const institutionProgramme = {
      ...programme,
      institutionId: null,
      sponsorId: null,
      budgetAmount: null,
      renewal: null,
    };
    expect(AidProgrammeSchema.parse(institutionProgramme)).toEqual(institutionProgramme);
  });

  it.each([
    { code: "aid_26" },
    { closesOn: "2026-12-05" },
    { budgetAmount: programme.maxAwardAmount - 1 },
    { maxAwardAmount: 0 },
    { renewal: { minGpa: 8.351, minAttendancePercent: 90 } },
    { renewal: { minGpa: 1e-7, minAttendancePercent: 90 } },
    { renewal: { minGpa: 10.01, minAttendancePercent: 90 } },
    { renewal: { minGpa: null, minAttendancePercent: 99.5 } },
    { renewal: { minGpa: null, minAttendancePercent: null, extra: true } },
  ])("rejects a programme with %j", (fields) => {
    expect(AidProgrammeSchema.safeParse({ ...programme, ...fields }).success).toBe(false);
  });
});

describe("AidApplicationSchema", () => {
  it.each<AidApplication>([
    draft,
    submitted,
    { ...submitted, status: "under_review" },
    approved,
    rejected,
    { ...submitted, status: "withdrawn" },
  ])("accepts a valid $status application", (application) => {
    expect(AidApplicationSchema.parse(application)).toEqual(application);
  });

  it("trims free text and accepts ten unique document ids", () => {
    const application = {
      ...rejected,
      statement: " Grant application. ",
      decisionNote: ` ${rejected.decisionNote ?? ""} `,
      documentFileIds: fileIds,
    };
    expect(AidApplicationSchema.parse(application)).toEqual({
      ...application,
      statement: "Grant application.",
      decisionNote: rejected.decisionNote,
    });
  });

  it.each([
    ["submitted without a submission time", { ...submitted, submittedAt: null }],
    ["draft with a submission time", { ...draft, submittedAt }],
    ["submitted before creation", { ...submitted, submittedAt: "2026-12-05T23:59:59Z" }],
    ["rejected without a note", { ...rejected, decisionNote: null }],
    ["rejected with a blank note", { ...rejected, decisionNote: " " }],
    ["rejected without a decider", { ...rejected, decidedByStaffProfileId: null }],
    ["approved without a decision time", { ...approved, decidedAt: null }],
    ["decided before submission", { ...approved, decidedAt: createdAt }],
    ["submitted with a decider", { ...approved, status: "submitted", decidedAt: null }],
    ["withdrawn with a decision time", { ...submitted, status: "withdrawn", decidedAt: updatedAt }],
    ["eleven documents", { ...draft, documentFileIds: [...fileIds, "file-11"] }],
    ["duplicate documents", { ...draft, documentFileIds: ["file-1", "file-1"] }],
    ["oversized statement", { ...draft, statement: "a".repeat(4001) }],
    ["oversized decision note", { ...rejected, decisionNote: "a".repeat(501) }],
  ])("rejects an application with %s", (_reason, application) => {
    expect(AidApplicationSchema.safeParse(application).success).toBe(false);
  });
});

describe("AidMeansTestSchema", () => {
  it("accepts a means test with ten evidence files and permits zero income", () => {
    expect(AidMeansTestSchema.parse(meansTest)).toEqual(meansTest);
    const unavailableIncome = { ...meansTest, annualHouseholdIncome: null };
    expect(AidMeansTestSchema.parse(unavailableIncome)).toEqual(unavailableIncome);
    const zeroIncome = { ...meansTest, annualHouseholdIncome: 0 };
    expect(AidMeansTestSchema.parse(zeroIncome)).toEqual(zeroIncome);
  });

  it.each([
    { dependants: meansTest.householdSize },
    { annualHouseholdIncome: -1 },
    { annualHouseholdIncome: 1.5 },
    { householdSize: 31 },
    { assessedAt: "2026-12-05T23:59:59Z" },
    { evidenceFileIds: [...fileIds, "file-11"] },
    { evidenceFileIds: ["file-1", "file-1"] },
  ])("rejects a means test with %j", (fields) => {
    expect(AidMeansTestSchema.safeParse({ ...meansTest, ...fields }).success).toBe(false);
  });
});

describe.each([
  { name: "sponsor", schema: AidSponsorSchema, record: sponsor },
  { name: "programme", schema: AidProgrammeSchema, record: programme },
  { name: "application", schema: AidApplicationSchema, record: draft },
  { name: "means test", schema: AidMeansTestSchema, record: meansTest },
])("Aid $name constraints", ({ schema, record }) => {
  it.each(["extra", "panNumber", "bankAccountNumber"])("rejects the unknown key %s", (key) => {
    expect(schema.safeParse({ ...record, [key]: "unexpected" }).success).toBe(false);
  });

  it("rejects an update before creation, including within the same millisecond", () => {
    expect(schema.safeParse({ ...record, updatedAt: "2026-12-05T23:59:59Z" }).success).toBe(false);
    expect(
      schema.safeParse({
        ...record,
        createdAt: "2026-12-06T00:00:00.0002Z",
        updatedAt: "2026-12-06T00:00:00.0001Z",
      }).success,
    ).toBe(false);
  });

  it("accepts an update at the same instant as creation", () => {
    const equalInstant = { ...record, updatedAt: "2026-12-06T00:00:00.000Z" };
    expect(schema.safeParse(equalInstant).success).toBe(true);
  });
});

describe("M87 write input schemas", () => {
  const applicationInput: AidApplicationInput = {
    clientId: "11111111-1111-4111-8111-111111111111",
    programmeId: programme.id,
    learnerId: draft.learnerId,
    academicYearId: draft.academicYearId,
    statement: "Requesting term support.",
    documentFileIds: ["file-1", "file-2"],
  };

  it("validates AidApplicationInputSchema", () => {
    const padded = { ...applicationInput, statement: " Requesting term support. " };
    const bare = { ...applicationInput, statement: null, documentFileIds: [] };
    expect(AidApplicationInputSchema.parse(padded)).toEqual(applicationInput);
    expect(AidApplicationInputSchema.parse(bare)).toEqual(bare);

    const invalid = [
      { clientId: "not-a-uuid" },
      { statement: "   " },
      { statement: "" },
      { statement: "a".repeat(4001) },
      { documentFileIds: ["file-1", "file-1"] },
      { documentFileIds: [...fileIds, "file-11"] },
      { extra: true },
    ];
    for (const bad of invalid) {
      expect(AidApplicationInputSchema.safeParse({ ...applicationInput, ...bad }).success).toBe(
        false,
      );
    }
  });

  it("validates AidApplicationDecisionInputSchema and requires note when rejected", () => {
    const valid: AidApplicationDecisionInput[] = [
      { decision: "approved", note: null },
      { decision: "approved", note: "Meets criteria." },
      { decision: "rejected", note: "Criteria not met." },
    ];
    for (const item of valid) expect(AidApplicationDecisionInputSchema.parse(item)).toEqual(item);
    expect(
      AidApplicationDecisionInputSchema.parse({ decision: "approved", note: " Meets criteria. " }),
    ).toEqual({ decision: "approved", note: "Meets criteria." });

    const missingNote = AidApplicationDecisionInputSchema.safeParse({
      decision: "rejected",
      note: null,
    });
    expect(missingNote.success).toBe(false);
    if (!missingNote.success) expect(missingNote.error.issues[0]?.path).toEqual(["note"]);

    for (const bad of [
      { decision: "rejected", note: "   " },
      { decision: "approved", note: "   " },
      { decision: "approved", note: "a".repeat(501) },
      { decision: "pending", note: null },
      { decision: "approved", note: null, extra: 1 },
    ]) {
      expect(AidApplicationDecisionInputSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("validates AidMatchDecisionInputSchema", () => {
    const valid: AidMatchDecisionInput[] = [{ decision: "accepted" }, { decision: "rejected" }];
    for (const item of valid) expect(AidMatchDecisionInputSchema.parse(item)).toEqual(item);
    for (const bad of [{ decision: "pending" }, { decision: "accepted", extra: true }, {}]) {
      expect(AidMatchDecisionInputSchema.safeParse(bad).success).toBe(false);
    }
  });
});
