import { describe, expect, it } from "vitest";
import {
  StatutoryReturnIssueSchema,
  StatutoryReturnOutcomeInputSchema,
  StatutoryReturnPackSchema,
  StatutoryReturnRunInputSchema,
  StatutoryReturnRunSchema,
  StatutoryReturnSubmitInputSchema,
} from "./statutory-returns";

const basePack = {
  id: "srp_udise_in_v1",
  code: "UDISE-PLUS",
  countryCode: "IN",
  name: "UDISE+ Annual School Return",
  authority: "Ministry of Education, Government of India",
  version: 1,
  effectiveFrom: "2026-04-01",
  effectiveTo: null,
  institutionTypes: ["k12", "ey"],
  fields: [
    {
      key: "udise_school_code",
      label: "UDISE school code",
      required: true,
      sourceModule: "M01",
    },
    {
      key: "learner_enrolment_total",
      label: "Total enrolled learners",
      required: true,
      sourceModule: "M13",
    },
  ],
  source: "UDISE+ 2026-27 data capture format (demo)",
  demo: true,
  createdAt: "2026-04-01T00:00:00Z",
};

const baseRun = {
  id: "srr_01",
  tenantId: "t_01",
  institutionId: "inst_01",
  packId: "srp_udise_in_v1",
  periodLabel: "2026-27",
  status: "draft" as const,
  preparedByStaffProfileId: "rp_staff_01",
  errorCount: 0,
  warningCount: 0,
  outputFileId: null,
  submittedByStaffProfileId: null,
  submittedAt: null,
  authorityReference: null,
  rejectionNote: null,
  createdAt: "2026-09-01T09:00:00Z",
  updatedAt: "2026-09-01T09:00:00Z",
};

const submittedRun = {
  ...baseRun,
  status: "submitted" as const,
  outputFileId: "file_udise_2026_01",
  submittedByStaffProfileId: "rp_staff_02",
  submittedAt: "2026-09-02T11:00:00Z",
  authorityReference: "UDISE-2026-9981",
  updatedAt: "2026-09-02T11:00:00Z",
};

const baseIssue = {
  id: "sri_01",
  tenantId: "t_01",
  runId: "srr_01",
  severity: "error" as const,
  kind: "missing" as const,
  fieldKey: "udise_school_code",
  recordRef: { entity: "institution" as const, id: "inst_01" },
  message: "Field udise_school_code is missing on institution inst_01",
  resolvedByStaffProfileId: null,
  resolvedAt: null,
  createdAt: "2026-09-01T09:05:00Z",
};

describe("StatutoryReturnPackSchema", () => {
  it("accepts a pack with and without effectiveTo", () => {
    expect(StatutoryReturnPackSchema.parse(basePack).effectiveTo).toBeNull();
    expect(
      StatutoryReturnPackSchema.parse({ ...basePack, effectiveTo: "2027-03-31" }).effectiveTo,
    ).toBe("2027-03-31");
  });

  it("rejects extra keys, bad codes or field keys, duplicates, and invalid dates", () => {
    const invalidPacks = [
      { ...basePack, extra: true },
      { ...basePack, fields: [{ ...basePack.fields[0], extra: 1 }] },
      { ...basePack, code: "udise_plus" },
      { ...basePack, code: "A" },
      { ...basePack, fields: [{ ...basePack.fields[0], key: "Bad-Key" }] },
      { ...basePack, fields: [basePack.fields[0], basePack.fields[0]] },
      { ...basePack, institutionTypes: ["k12", "k12"] },
      { ...basePack, effectiveTo: "2026-04-01" },
      { ...basePack, effectiveTo: "2026-03-31" },
    ];
    for (const pack of invalidPacks) {
      expect(StatutoryReturnPackSchema.safeParse(pack).success).toBe(false);
    }
  });
});

describe("StatutoryReturnRunSchema", () => {
  it("accepts draft, needs_fixes, ready, submitted, accepted, and rejected runs", () => {
    expect(StatutoryReturnRunSchema.parse(baseRun).status).toBe("draft");
    expect(
      StatutoryReturnRunSchema.parse({
        ...baseRun,
        status: "needs_fixes",
        errorCount: 2,
        warningCount: 1,
        updatedAt: "2026-09-01T09:10:00Z",
      }).status,
    ).toBe("needs_fixes");
    expect(
      StatutoryReturnRunSchema.parse({
        ...baseRun,
        status: "ready",
        errorCount: 0,
        warningCount: 1,
        outputFileId: "file_udise_2026_01",
        updatedAt: "2026-09-01T10:00:00Z",
      }).status,
    ).toBe("ready");
    expect(StatutoryReturnRunSchema.parse(submittedRun).status).toBe("submitted");
    expect(
      StatutoryReturnRunSchema.parse({
        ...submittedRun,
        status: "accepted",
        authorityReference: null,
        updatedAt: "2026-09-03T08:00:00Z",
      }).status,
    ).toBe("accepted");
    expect(
      StatutoryReturnRunSchema.parse({
        ...submittedRun,
        status: "rejected",
        rejectionNote: "Portal returned a mismatch on section 2 enrolment totals",
        updatedAt: "2026-09-04T08:00:00Z",
      }).status,
    ).toBe("rejected");
  });

  it("rejects extra keys, invalid status combinations, bad file ids, and out-of-order dates", () => {
    const invalidRuns = [
      { ...baseRun, extra: true },
      { ...baseRun, status: "ready", errorCount: 1, outputFileId: "file_udise_2026_01" },
      { ...baseRun, status: "ready", errorCount: 0, outputFileId: null },
      { ...baseRun, status: "ready", outputFileId: "t/t_01/m88/file_01" },
      { ...baseRun, status: "draft", outputFileId: "file_udise_2026_01" },
      { ...submittedRun, submittedByStaffProfileId: null },
      { ...submittedRun, submittedAt: null },
      { ...submittedRun, submittedAt: "2026-09-01T08:59:59Z" },
      { ...baseRun, status: "draft", authorityReference: "UDISE-2026-9981" },
      { ...submittedRun, status: "rejected", rejectionNote: null },
      { ...submittedRun, rejectionNote: "Should not be present" },
      { ...baseRun, updatedAt: "2026-09-01T08:59:59Z" },
    ];
    for (const run of invalidRuns) {
      expect(StatutoryReturnRunSchema.safeParse(run).success).toBe(false);
    }
  });
});

describe("StatutoryReturnIssueSchema", () => {
  it("accepts open and resolved issues", () => {
    expect(StatutoryReturnIssueSchema.parse(baseIssue).resolvedAt).toBeNull();
    expect(
      StatutoryReturnIssueSchema.parse({ ...baseIssue, recordRef: null }).recordRef,
    ).toBeNull();
    expect(
      StatutoryReturnIssueSchema.parse({
        ...baseIssue,
        severity: "warning",
        kind: "inconsistent",
        resolvedByStaffProfileId: "rp_staff_01",
        resolvedAt: "2026-09-01T09:30:00Z",
      }).resolvedByStaffProfileId,
    ).toBe("rp_staff_01");
  });

  it("rejects extra keys, bad fieldKey, half-resolved issues, and resolvedAt before createdAt", () => {
    const invalidIssues = [
      { ...baseIssue, extra: true },
      { ...baseIssue, recordRef: { entity: "learner", id: "lrn_01", extra: true } },
      { ...baseIssue, fieldKey: "1bad" },
      { ...baseIssue, resolvedByStaffProfileId: null, resolvedAt: "2026-09-01T09:30:00Z" },
      { ...baseIssue, resolvedByStaffProfileId: "rp_staff_01", resolvedAt: null },
      {
        ...baseIssue,
        resolvedByStaffProfileId: "rp_staff_01",
        resolvedAt: "2026-09-01T09:04:59Z",
      },
    ];
    for (const issue of invalidIssues) {
      expect(StatutoryReturnIssueSchema.safeParse(issue).success).toBe(false);
    }
  });
});

describe("M88 statutory return write input schemas", () => {
  const validRunInput = {
    clientId: "11111111-1111-4111-8111-111111111111",
    packId: "srp_udise_in_v1",
    institutionId: "inst_01",
    periodLabel: "Spring 2027",
  };

  it("validates StatutoryReturnRunInputSchema strictly", () => {
    expect(StatutoryReturnRunInputSchema.parse(validRunInput).periodLabel).toBe("Spring 2027");
    const invalid = [
      { ...validRunInput, extra: true },
      { ...validRunInput, clientId: "not-a-uuid" },
      { ...validRunInput, packId: "" },
      { ...validRunInput, institutionId: "" },
      { ...validRunInput, periodLabel: "   " },
      { ...validRunInput, periodLabel: "x".repeat(41) },
    ];
    for (const input of invalid) {
      expect(StatutoryReturnRunInputSchema.safeParse(input).success).toBe(false);
    }
  });

  it("validates StatutoryReturnSubmitInputSchema strictly", () => {
    expect(
      StatutoryReturnSubmitInputSchema.parse({ authorityReference: null }).authorityReference,
    ).toBeNull();
    expect(
      StatutoryReturnSubmitInputSchema.parse({ authorityReference: "REF-2026-01" })
        .authorityReference,
    ).toBe("REF-2026-01");
    const invalid = [
      { authorityReference: null, extra: 1 },
      { authorityReference: "   " },
      { authorityReference: "x".repeat(101) },
    ];
    for (const input of invalid) {
      expect(StatutoryReturnSubmitInputSchema.safeParse(input).success).toBe(false);
    }
  });

  it("validates StatutoryReturnOutcomeInputSchema and rejectionNote path", () => {
    expect(
      StatutoryReturnOutcomeInputSchema.parse({ outcome: "accepted", rejectionNote: null }).outcome,
    ).toBe("accepted");
    expect(
      StatutoryReturnOutcomeInputSchema.parse({
        outcome: "rejected",
        rejectionNote: "Mismatch in section 2 totals.",
      }).rejectionNote,
    ).toBe("Mismatch in section 2 totals.");

    const missingNote = StatutoryReturnOutcomeInputSchema.safeParse({
      outcome: "rejected",
      rejectionNote: null,
    });
    expect(missingNote.success).toBe(false);
    if (!missingNote.success) {
      expect(missingNote.error.issues[0]?.path).toEqual(["rejectionNote"]);
    }

    const extraNote = StatutoryReturnOutcomeInputSchema.safeParse({
      outcome: "accepted",
      rejectionNote: "Should not be set when accepted.",
    });
    expect(extraNote.success).toBe(false);
    if (!extraNote.success) {
      expect(extraNote.error.issues[0]?.path).toEqual(["rejectionNote"]);
    }

    const invalid = [
      { outcome: "accepted", rejectionNote: null, extra: true },
      { outcome: "submitted", rejectionNote: null },
      { outcome: "rejected", rejectionNote: "   " },
      { outcome: "rejected", rejectionNote: "x".repeat(1001) },
    ];
    for (const input of invalid) {
      expect(StatutoryReturnOutcomeInputSchema.safeParse(input).success).toBe(false);
    }
  });
});
