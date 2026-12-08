import { describe, expect, it } from "vitest";
import {
  PolicyAcknowledgementInputSchema,
  PolicyAcknowledgementSchema,
  PolicyAudienceSchema,
  PolicySchema,
  PolicyVersionApproveInputSchema,
  PolicyVersionSchema,
  type Policy,
  type PolicyAcknowledgement,
  type PolicyVersion,
} from "./policies";

const tenantPolicy: Policy = {
  id: "pol_safe_01",
  tenantId: "ten_nb",
  institutionId: null,
  code: "POL-SAFE-01",
  title: "Safeguarding and Child Protection Policy",
  category: "safeguarding",
  ownerStaffProfileId: "rp_staff_01",
  reviewEveryMonths: 12,
  active: true,
  createdAt: "2026-08-01T09:00:00Z",
  updatedAt: "2026-08-01T09:00:00Z",
};

const institutionPolicy: Policy = {
  ...tenantPolicy,
  id: "pol_it_01",
  institutionId: "inst_nb",
  code: "IT-DATA-2026",
  title: "Acceptable IT and Data Use Policy",
  category: "it_data",
  reviewEveryMonths: 24,
  updatedAt: "2026-08-15T10:30:00Z",
};

const draftVersion: PolicyVersion = {
  id: "pv_01",
  tenantId: "ten_nb",
  policyId: "pol_safe_01",
  version: 1,
  fileId: "file_pol_01",
  changeSummary: "Initial draft for annual review",
  status: "draft",
  approvedByStaffProfileId: null,
  approvedAt: null,
  approvingBodyId: null,
  effectiveFrom: null,
  nextReviewOn: null,
  acknowledgementRequired: false,
  audiences: [],
  acknowledgeWithinDays: null,
  createdAt: "2026-08-02T08:00:00Z",
  updatedAt: "2026-08-02T08:00:00Z",
};

const approvedVersion: PolicyVersion = {
  id: "pv_02",
  tenantId: "ten_nb",
  policyId: "pol_safe_01",
  version: 2,
  fileId: "file_pol_02",
  changeSummary: "Updated reporting contacts and mandatory annual sign-off",
  status: "approved",
  approvedByStaffProfileId: "rp_chair_01",
  approvedAt: "2026-08-20T14:00:00Z",
  approvingBodyId: "gb_board_01",
  effectiveFrom: "2026-09-01",
  nextReviewOn: "2027-09-01",
  acknowledgementRequired: true,
  audiences: ["all_staff", "governors"],
  acknowledgeWithinDays: 14,
  createdAt: "2026-08-10T09:00:00Z",
  updatedAt: "2026-08-20T14:05:00Z",
};

const supersededVersion: PolicyVersion = {
  ...approvedVersion,
  id: "pv_03",
  version: 1,
  fileId: "file_pol_00",
  changeSummary: "Previous academic year version",
  status: "superseded",
  approvingBodyId: null,
  acknowledgementRequired: false,
  audiences: [],
  acknowledgeWithinDays: null,
};

const staffAck: PolicyAcknowledgement = {
  id: "pa_01",
  tenantId: "ten_nb",
  policyVersionId: "pv_02",
  subject: { kind: "staff", id: "rp_staff_02" },
  acknowledgedAt: "2026-09-02T08:15:00Z",
  clientId: "550e8400-e29b-41d4-a716-446655440000",
  createdAt: "2026-09-02T08:15:05Z",
};

describe("PolicyAudienceSchema", () => {
  it("accepts all defined policy audiences and rejects unknown values", () => {
    for (const audience of [
      "all_staff",
      "teaching_staff",
      "learners",
      "guardians",
      "governors",
    ] as const) {
      expect(PolicyAudienceSchema.safeParse(audience).success).toBe(true);
    }
    expect(PolicyAudienceSchema.safeParse("public").success).toBe(false);
  });
});

describe("PolicySchema", () => {
  it("accepts a tenant-wide policy and an institution-scoped policy", () => {
    expect(PolicySchema.safeParse(tenantPolicy).success).toBe(true);
    expect(PolicySchema.safeParse(institutionPolicy).success).toBe(true);
    expect(PolicySchema.safeParse({ ...tenantPolicy, reviewEveryMonths: 1 }).success).toBe(true);
    expect(PolicySchema.safeParse({ ...tenantPolicy, reviewEveryMonths: 60 }).success).toBe(true);
  });

  it("rejects bad codes, out-of-range review intervals, extra keys and reversed timestamps", () => {
    for (const code of ["A", "pol-01", "-POL-01", "POL/01", "POL 01", "A".repeat(33)]) {
      expect(PolicySchema.safeParse({ ...tenantPolicy, code }).success).toBe(false);
    }
    const invalidPolicies = [
      { ...tenantPolicy, reviewEveryMonths: 0 },
      { ...tenantPolicy, reviewEveryMonths: 61 },
      { ...tenantPolicy, extra: true },
      { ...tenantPolicy, updatedAt: "2026-07-31T23:59:59Z" },
    ];
    for (const candidate of invalidPolicies) {
      expect(PolicySchema.safeParse(candidate).success).toBe(false);
    }
  });
});

describe("PolicyVersionSchema", () => {
  it("accepts draft, approved and superseded versions with and without acknowledgement", () => {
    const validVersions: PolicyVersion[] = [
      draftVersion,
      {
        ...draftVersion,
        acknowledgementRequired: true,
        audiences: ["teaching_staff", "learners"],
        acknowledgeWithinDays: 30,
      },
      approvedVersion,
      {
        ...approvedVersion,
        acknowledgementRequired: false,
        audiences: [],
        acknowledgeWithinDays: null,
      },
      supersededVersion,
      {
        ...supersededVersion,
        acknowledgementRequired: true,
        audiences: ["all_staff", "teaching_staff", "learners", "guardians", "governors"],
        acknowledgeWithinDays: 90,
      },
    ];
    for (const version of validVersions) {
      expect(PolicyVersionSchema.safeParse(version).success).toBe(true);
    }
  });

  it("rejects bad approval, review date, acknowledgement, extra keys and timestamps", () => {
    const invalidVersions: Record<string, unknown>[] = [
      { ...approvedVersion, approvedByStaffProfileId: null },
      { ...approvedVersion, approvedAt: null },
      { ...approvedVersion, effectiveFrom: null, nextReviewOn: null },
      { ...approvedVersion, nextReviewOn: null },
      { ...approvedVersion, approvedAt: "2026-08-10T08:59:59Z" },
      { ...supersededVersion, approvedByStaffProfileId: null },
      { ...draftVersion, approvedAt: "2026-08-02T09:00:00Z" },
      { ...draftVersion, approvedByStaffProfileId: "rp_chair_01" },
      { ...draftVersion, effectiveFrom: "2026-09-01", nextReviewOn: "2027-09-01" },
      { ...draftVersion, nextReviewOn: "2027-09-01" },
      { ...approvedVersion, nextReviewOn: "2026-09-01" },
      { ...approvedVersion, nextReviewOn: "2026-08-31" },
      { ...approvedVersion, audiences: [] },
      { ...approvedVersion, acknowledgeWithinDays: null },
      { ...approvedVersion, acknowledgeWithinDays: 0 },
      { ...approvedVersion, acknowledgeWithinDays: 91 },
      { ...approvedVersion, audiences: ["all_staff", "all_staff"] },
      { ...draftVersion, audiences: ["all_staff"] },
      { ...draftVersion, acknowledgeWithinDays: 7 },
      { ...approvedVersion, extra: "nope" },
      { ...approvedVersion, updatedAt: "2026-08-10T08:59:59.999999Z" },
    ];
    for (const candidate of invalidVersions) {
      expect(PolicyVersionSchema.safeParse(candidate).success).toBe(false);
    }
  });
});

describe("PolicyAcknowledgementSchema", () => {
  it("accepts acknowledgements for staff, learner and guardian subjects", () => {
    for (const subject of [
      { kind: "staff", id: "rp_staff_02" },
      { kind: "learner", id: "lrn_01" },
      { kind: "guardian", id: "rp_guard_01" },
    ] as const) {
      expect(PolicyAcknowledgementSchema.safeParse({ ...staffAck, subject }).success).toBe(true);
    }
    const sameInstant = { ...staffAck, createdAt: staffAck.acknowledgedAt };
    expect(PolicyAcknowledgementSchema.safeParse(sameInstant).success).toBe(true);
  });

  it("rejects extra keys (including ipAddress), bad clientId and reversed timestamps", () => {
    const invalidAcks: Record<string, unknown>[] = [
      { ...staffAck, ipAddress: "203.0.113.10" },
      { ...staffAck, deviceId: "dev_01" },
      { ...staffAck, subject: { ...staffAck.subject, extra: 1 } },
      { ...staffAck, clientId: "not-a-uuid" },
      { ...staffAck, createdAt: "2026-09-02T08:14:59.999999Z" },
    ];
    for (const candidate of invalidAcks) {
      expect(PolicyAcknowledgementSchema.safeParse(candidate).success).toBe(false);
    }
  });
});

describe("M90 policy write input schemas", () => {
  it("validates PolicyVersionApproveInputSchema", () => {
    const valid = [
      { effectiveFrom: "2026-11-01", nextReviewOn: "2027-11-01", approvingBodyId: "gb_board_01" },
      { effectiveFrom: "2026-11-01", nextReviewOn: null, approvingBodyId: null },
    ];
    for (const item of valid) {
      expect(PolicyVersionApproveInputSchema.safeParse(item).success).toBe(true);
    }
    const invalid = [
      { effectiveFrom: "2026-11-01", nextReviewOn: "2026-11-01", approvingBodyId: null },
      { effectiveFrom: "2026-11-01", nextReviewOn: "2026-10-31", approvingBodyId: null },
      { effectiveFrom: "bad-date", nextReviewOn: null, approvingBodyId: null },
      { effectiveFrom: "2026-11-01", nextReviewOn: null, approvingBodyId: null, extra: 1 },
    ];
    for (const item of invalid) {
      expect(PolicyVersionApproveInputSchema.safeParse(item).success).toBe(false);
    }
  });

  it("validates PolicyAcknowledgementInputSchema", () => {
    const valid = {
      clientId: "550e8400-e29b-41d4-a716-446655440000",
      policyVersionId: "pv_02",
    };
    expect(PolicyAcknowledgementInputSchema.safeParse(valid).success).toBe(true);
    for (const bad of [
      { ...valid, clientId: "not-a-uuid" },
      { ...valid, policyVersionId: "" },
      { ...valid, subject: { kind: "staff", id: "rp_staff_02" } },
      { ...valid, note: "no free text" },
    ]) {
      expect(PolicyAcknowledgementInputSchema.safeParse(bad).success).toBe(false);
    }
  });
});
