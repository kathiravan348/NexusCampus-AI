import { describe, expect, it } from "vitest";
import {
  AccreditationCriterionSchema,
  AccreditationEvidenceLinkInputSchema,
  AccreditationEvidenceReviewInputSchema,
  AccreditationSectionInputSchema,
  AccreditationSectionReviewInputSchema,
  AccreditationSelfStudyStatusInputSchema,
  AccreditationEvidenceLinkSchema,
  AccreditationFrameworkSchema,
  AccreditationSelfStudyReportSchema,
} from "./accreditation";

const globalFramework = {
  id: "acc_fw_naac_v1",
  tenantId: null,
  code: "NAAC-2026",
  name: "NAAC Institutional Accreditation Framework",
  authority: "National Assessment and Accreditation Council",
  country: "IN",
  institutionTypes: ["he"],
  version: "2026.1",
  status: "active" as const,
  demo: true,
  createdAt: "2026-04-01T00:00:00Z",
  updatedAt: "2026-04-01T00:00:00Z",
};

const topCriterion = {
  id: "acc_crit_1",
  frameworkId: "acc_fw_naac_v1",
  parentId: null,
  code: "1",
  title: "Curricular Aspects",
  description: "Curriculum design, academic flexibility and feedback systems.",
  weight: 15,
  sortOrder: 1,
  createdAt: "2026-04-01T00:00:00Z",
  updatedAt: "2026-04-01T00:00:00Z",
};

const baseEvidence = {
  id: "acc_ev_01",
  tenantId: "t_01",
  institutionId: "inst_01",
  criterionId: "acc_crit_1_1",
  sourceModule: "M29",
  sourceRef: { entity: "outcome_framework", id: "of_01" },
  fileId: null,
  summary: "Approved undergraduate curriculum map for 2026-27 academic cycle",
  aiSuggested: true,
  status: "proposed" as const,
  reviewedByStaffProfileId: null,
  reviewedAt: null,
  createdAt: "2026-09-01T09:00:00Z",
  updatedAt: "2026-09-01T09:00:00Z",
};

const manualSection = {
  criterionId: "acc_crit_1",
  body: "Curriculum review committees convene annually with industry and faculty representatives.",
  aiDrafted: false,
  reviewedByStaffProfileId: null,
  reviewedAt: null,
};

const unreviewedAiSection = {
  criterionId: "acc_crit_1_1",
  body: "Draft summary of programme outcome alignment based on accepted curriculum evidence.",
  aiDrafted: true,
  reviewedByStaffProfileId: null,
  reviewedAt: null,
};

const reviewedAiSection = {
  ...unreviewedAiSection,
  reviewedByStaffProfileId: "rp_staff_02",
  reviewedAt: "2026-09-05T14:00:00Z",
};

const baseReport = {
  id: "acc_ssr_01",
  tenantId: "t_01",
  institutionId: "inst_01",
  frameworkId: "acc_fw_naac_v1",
  cycleLabel: "Cycle 3 (2026-27)",
  status: "drafting" as const,
  sections: [manualSection, unreviewedAiSection],
  approvedByStaffProfileId: null,
  approvedAt: null,
  submittedAt: null,
  outputFileId: null,
  createdAt: "2026-09-01T09:00:00Z",
  updatedAt: "2026-09-01T09:00:00Z",
};

const approvedReport = {
  ...baseReport,
  status: "approved" as const,
  sections: [manualSection, reviewedAiSection],
  approvedByStaffProfileId: "rp_staff_01",
  approvedAt: "2026-09-10T10:00:00Z",
  updatedAt: "2026-09-10T10:00:00Z",
};

const submittedReport = {
  ...approvedReport,
  status: "submitted" as const,
  submittedAt: "2026-09-12T11:30:00Z",
  outputFileId: "file_acc_ssr_01",
  updatedAt: "2026-09-12T11:30:00Z",
};

describe("AccreditationFrameworkSchema", () => {
  it("accepts a global framework and a tenant framework", () => {
    expect(AccreditationFrameworkSchema.parse(globalFramework).tenantId).toBeNull();
    const tenantFramework = AccreditationFrameworkSchema.parse({
      ...globalFramework,
      id: "acc_fw_tenant_01",
      tenantId: "t_01",
      code: "CIS-INTL-1",
      country: null,
      institutionTypes: ["k12", "ey"],
      status: "draft",
      demo: false,
      updatedAt: "2026-04-02T08:00:00Z",
    });
    expect(tenantFramework.tenantId).toBe("t_01");
    expect(tenantFramework.country).toBeNull();
  });

  it("rejects extra keys, bad codes, duplicate types, and out-of-order timestamps", () => {
    const invalid = [
      { ...globalFramework, extra: true },
      { ...globalFramework, code: "naac-2026" },
      { ...globalFramework, code: "-NAAC" },
      { ...globalFramework, code: "A" },
      { ...globalFramework, code: "NAAC_2026" },
      { ...globalFramework, institutionTypes: ["he", "he"] },
      { ...globalFramework, institutionTypes: [] },
      { ...globalFramework, updatedAt: "2026-03-31T23:59:59Z" },
    ];
    for (const item of invalid) {
      expect(AccreditationFrameworkSchema.safeParse(item).success).toBe(false);
    }
  });
});

describe("AccreditationCriterionSchema", () => {
  it("accepts a top-level criterion and a child criterion", () => {
    expect(AccreditationCriterionSchema.parse(topCriterion).parentId).toBeNull();
    const child = AccreditationCriterionSchema.parse({
      ...topCriterion,
      id: "acc_crit_1_1",
      parentId: "acc_crit_1",
      code: "1.1.a",
      description: null,
      weight: 12.75,
      sortOrder: 10,
    });
    expect(child.parentId).toBe("acc_crit_1");
    expect(AccreditationCriterionSchema.parse({ ...topCriterion, weight: null }).weight).toBeNull();
  });

  it("rejects extra keys, self-parenting, bad weight or code, and out-of-order times", () => {
    const invalid = [
      { ...topCriterion, extra: true },
      { ...topCriterion, parentId: topCriterion.id },
      { ...topCriterion, weight: 100.001 },
      { ...topCriterion, weight: 12.345 },
      { ...topCriterion, weight: -0.5 },
      { ...topCriterion, code: ".1" },
      { ...topCriterion, sortOrder: -1 },
      { ...topCriterion, updatedAt: "2026-03-31T23:59:59Z" },
    ];
    for (const item of invalid) {
      expect(AccreditationCriterionSchema.safeParse(item).success).toBe(false);
    }
  });
});

describe("AccreditationEvidenceLinkSchema", () => {
  it("accepts proposed, accepted, and rejected evidence (AI and manual)", () => {
    expect(AccreditationEvidenceLinkSchema.parse(baseEvidence).status).toBe("proposed");
    expect(
      AccreditationEvidenceLinkSchema.parse({
        ...baseEvidence,
        sourceRef: null,
        fileId: "file_acc_ev_01",
        aiSuggested: false,
        status: "accepted",
        reviewedByStaffProfileId: "rp_staff_01",
        reviewedAt: "2026-09-02T10:00:00Z",
        updatedAt: "2026-09-02T10:00:00Z",
      }).status,
    ).toBe("accepted");
    expect(
      AccreditationEvidenceLinkSchema.parse({
        ...baseEvidence,
        fileId: "file_acc_ev_02",
        status: "rejected",
        reviewedByStaffProfileId: "rp_staff_02",
        reviewedAt: "2026-09-01T09:00:00Z",
      }).status,
    ).toBe("rejected");
  });

  it("rejects extra keys, missing source/file, invalid review state, and bad times", () => {
    const invalid = [
      { ...baseEvidence, extra: true },
      { ...baseEvidence, sourceRef: { entity: "outcome_framework", id: "of_01", extra: 1 } },
      { ...baseEvidence, sourceRef: null, fileId: null },
      { ...baseEvidence, fileId: "t/t_01/m72/file_01" },
      { ...baseEvidence, status: "accepted", reviewedByStaffProfileId: null, reviewedAt: null },
      {
        ...baseEvidence,
        status: "accepted",
        reviewedByStaffProfileId: null,
        reviewedAt: "2026-09-02T10:00:00Z",
      },
      { ...baseEvidence, status: "proposed", reviewedAt: "2026-09-02T10:00:00Z" },
      { ...baseEvidence, status: "proposed", reviewedByStaffProfileId: "rp_staff_01" },
      {
        ...baseEvidence,
        status: "accepted",
        reviewedByStaffProfileId: "rp_staff_01",
        reviewedAt: "2026-09-01T08:59:59Z",
      },
      { ...baseEvidence, updatedAt: "2026-09-01T08:59:59Z" },
    ];
    for (const item of invalid) {
      expect(AccreditationEvidenceLinkSchema.safeParse(item).success).toBe(false);
    }
  });
});

describe("AccreditationSelfStudyReportSchema", () => {
  it("accepts drafting, in_review, approved, and submitted reports", () => {
    expect(AccreditationSelfStudyReportSchema.parse(baseReport).status).toBe("drafting");
    expect(
      AccreditationSelfStudyReportSchema.parse({
        ...baseReport,
        status: "in_review",
        updatedAt: "2026-09-03T10:00:00Z",
      }).status,
    ).toBe("in_review");
    expect(AccreditationSelfStudyReportSchema.parse(approvedReport).status).toBe("approved");
    expect(AccreditationSelfStudyReportSchema.parse(submittedReport).status).toBe("submitted");
  });

  it("rejects extra keys, duplicate criteria, unreviewed AI sections, and bad fields", () => {
    const invalid = [
      { ...baseReport, extra: true },
      { ...baseReport, sections: [{ ...manualSection, extra: true }] },
      { ...baseReport, sections: [manualSection, { ...manualSection }] },
      {
        ...baseReport,
        sections: [{ ...unreviewedAiSection, reviewedByStaffProfileId: "rp_staff_01" }],
      },
      { ...approvedReport, sections: [manualSection, unreviewedAiSection] },
      { ...submittedReport, sections: [manualSection, unreviewedAiSection] },
      { ...submittedReport, outputFileId: null },
      { ...submittedReport, outputFileId: "https://storage.example/file_01" },
      { ...approvedReport, outputFileId: "file_acc_ssr_01" },
      { ...baseReport, approvedAt: "2026-09-02T10:00:00Z" },
      { ...approvedReport, approvedByStaffProfileId: null },
      { ...approvedReport, approvedAt: "2026-09-01T08:59:59Z" },
      { ...submittedReport, submittedAt: null },
      { ...submittedReport, submittedAt: "2026-09-10T09:59:59Z" },
      { ...baseReport, updatedAt: "2026-09-01T08:59:59Z" },
    ];
    for (const item of invalid) {
      expect(AccreditationSelfStudyReportSchema.safeParse(item).success).toBe(false);
    }
  });
});

describe("M72 write inputs", () => {
  const { institutionId, criterionId, sourceModule, sourceRef, summary } = baseEvidence;
  const evidence = {
    clientId: "7283cb5f-629e-4ef2-b56d-4811dc862a9a",
    institutionId,
    criterionId,
    sourceModule,
    sourceRef,
    summary,
  };

  it.each([
    [AccreditationEvidenceLinkInputSchema, evidence],
    [AccreditationEvidenceReviewInputSchema, { decision: "accepted" }],
    [AccreditationSectionInputSchema, { criterionId, body: manualSection.body }],
    [AccreditationSectionReviewInputSchema, { criterionId }],
    [AccreditationSelfStudyStatusInputSchema, { status: "in_review" }],
  ])("parses its write payload and rejects extra fields", (schema, input) => {
    expect(schema.safeParse(input).success).toBe(true);
    expect(schema.safeParse({ ...input, tenantId: "unexpected" }).success).toBe(false);
  });
});
