import { describe, expect, it } from "vitest";
import {
  AidAwardSchema,
  AidDisbursementSchema,
  AidEligibilityMatchSchema,
  AidRenewalCheckSchema,
  AidSponsorReportSchema,
} from "./aid-awards";

const T1 = "2026-07-01T09:00:00Z";
const T2 = "2026-07-02T10:30:00Z";
const T0 = "2026-06-30T23:59:59Z";

const baseAward = {
  id: "awd-1",
  tenantId: "ten-1",
  programmeId: "prg-1",
  applicationId: "app-1",
  learnerId: "lrn-1",
  academicYearId: "ay-2026",
  currency: "INR",
  amount: 2500000,
  status: "offered" as const,
  offeredByStaffProfileId: "stf-1",
  offeredAt: T1,
  respondedAt: null,
  awardLetterFileId: "file-letter-1",
  endReason: null,
  createdAt: T1,
  updatedAt: T1,
};

const baseRenewal = {
  id: "ren-1",
  tenantId: "ten-1",
  awardId: "awd-1",
  academicYearId: "ay-2027",
  gpa: 8.75,
  attendancePercent: 92,
  result: "pending" as const,
  decidedByStaffProfileId: null,
  decidedAt: null,
  note: null,
  createdAt: T1,
  updatedAt: T1,
};

const baseDisbursement = {
  id: "disb-1",
  tenantId: "ten-1",
  awardId: "awd-1",
  currency: "INR",
  amount: 1250000,
  method: "fee_credit" as const,
  feeInvoiceId: "inv-1",
  status: "scheduled" as const,
  scheduledOn: "2026-08-01",
  postedAt: null,
  reversalReason: null,
  createdAt: T1,
  updatedAt: T1,
};

const baseReport = {
  id: "rep-1",
  tenantId: "ten-1",
  sponsorId: "spn-1",
  periodStart: "2026-04-01",
  periodEnd: "2027-03-31",
  currency: "INR",
  awardCount: 12,
  disbursedAmount: 18000000,
  status: "draft" as const,
  fileId: null,
  sharedByStaffProfileId: null,
  sharedAt: null,
  createdAt: T1,
  updatedAt: T1,
};

const baseMatch = {
  id: "mat-1",
  tenantId: "ten-1",
  applicationId: "app-1",
  aiGenerated: true as const,
  suggestedProgrammeIds: ["prg-1", "prg-2"],
  reasons: ["Meets merit grade threshold for programme", "Within income band"],
  createdAt: T1,
  decision: "pending" as const,
  decidedByStaffProfileId: null,
  decidedAt: null,
};

describe("AidAwardSchema", () => {
  it("accepts every award status", () => {
    const cases = [
      { ...baseAward, status: "offered", awardLetterFileId: null },
      { ...baseAward, status: "accepted", respondedAt: T1 },
      { ...baseAward, status: "declined", respondedAt: T2 },
      { ...baseAward, status: "active", respondedAt: T2, updatedAt: T2 },
      { ...baseAward, status: "suspended", respondedAt: T2, endReason: "Renewal check" },
      { ...baseAward, status: "ended", respondedAt: T2, endReason: "Learner graduated" },
    ];
    for (const row of cases) expect(AidAwardSchema.safeParse(row).success).toBe(true);
  });

  it("rejects invalid amounts, timestamps, reasons, and extra keys", () => {
    const bad = [
      { ...baseAward, amount: 0 },
      { ...baseAward, status: "accepted", respondedAt: null },
      { ...baseAward, status: "offered", respondedAt: T2 },
      { ...baseAward, status: "accepted", respondedAt: T0 },
      {
        ...baseAward,
        status: "accepted",
        offeredAt: "2026-07-01T09:00:00.000100Z",
        respondedAt: "2026-07-01T09:00:00.000099Z",
      },
      { ...baseAward, status: "ended", respondedAt: T2, endReason: null },
      { ...baseAward, status: "suspended", respondedAt: T2, endReason: "   " },
      { ...baseAward, status: "active", respondedAt: T2, endReason: "Unexpected" },
      { ...baseAward, updatedAt: T0 },
      { ...baseAward, extra: true },
    ];
    for (const row of bad) expect(AidAwardSchema.safeParse(row).success).toBe(false);
  });
});

describe("AidRenewalCheckSchema", () => {
  const decided = { ...baseRenewal, decidedByStaffProfileId: "stf-2", decidedAt: T2 };

  it("accepts every renewal result", () => {
    const cases = [
      { ...baseRenewal, gpa: null, attendancePercent: null },
      { ...decided, result: "met" },
      { ...decided, result: "met", note: "Verified against transcript" },
      { ...decided, result: "not_met", note: "Attendance fell below 80%" },
      { ...decided, result: "waived", note: "Medical absence approved" },
    ];
    for (const row of cases) expect(AidRenewalCheckSchema.safeParse(row).success).toBe(true);
  });

  it("rejects missing decider, missing note, bad metrics, timestamps, and extra keys", () => {
    const bad = [
      { ...decided, result: "met", decidedByStaffProfileId: null },
      { ...decided, result: "met", decidedAt: null },
      { ...decided, result: "pending" },
      { ...decided, result: "not_met", note: null },
      { ...decided, result: "waived", note: "   " },
      { ...baseRenewal, gpa: 8.125 },
      { ...baseRenewal, gpa: 10.1 },
      { ...baseRenewal, attendancePercent: 101 },
      { ...baseRenewal, updatedAt: T0 },
      { ...baseRenewal, extra: true },
    ];
    for (const row of bad) expect(AidRenewalCheckSchema.safeParse(row).success).toBe(false);
  });
});

describe("AidDisbursementSchema", () => {
  it("accepts fee-credit, bank-transfer, and cheque disbursements across statuses", () => {
    const bankBase = { ...baseDisbursement, method: "bank_transfer" as const, feeInvoiceId: null };
    const cases = [
      baseDisbursement,
      { ...baseDisbursement, status: "posted", postedAt: T2, updatedAt: T2 },
      { ...baseDisbursement, status: "reversed", postedAt: T2, reversalReason: "Duplicate" },
      bankBase,
      { ...bankBase, status: "posted", postedAt: T2 },
      { ...bankBase, status: "reversed", postedAt: T2, reversalReason: "Transfer bounced" },
      { ...bankBase, method: "cheque" as const },
    ];
    for (const row of cases) expect(AidDisbursementSchema.safeParse(row).success).toBe(true);
  });

  it("rejects invoice mismatch, missing reversal reason, bank fields, and bad times", () => {
    const bad = [
      { ...baseDisbursement, amount: 0 },
      { ...baseDisbursement, method: "fee_credit", feeInvoiceId: null },
      { ...baseDisbursement, method: "bank_transfer", feeInvoiceId: "inv-1" },
      { ...baseDisbursement, method: "cheque", feeInvoiceId: "inv-1" },
      { ...baseDisbursement, status: "posted", postedAt: null },
      { ...baseDisbursement, status: "scheduled", postedAt: T2 },
      { ...baseDisbursement, status: "reversed", postedAt: T2, reversalReason: null },
      { ...baseDisbursement, status: "posted", postedAt: T2, reversalReason: "Not reversed" },
      { ...baseDisbursement, updatedAt: T0 },
      { ...baseDisbursement, bankAccountNumber: "1234567890" },
      { ...baseDisbursement, ifsc: "HDFC0001234" },
    ];
    for (const row of bad) expect(AidDisbursementSchema.safeParse(row).success).toBe(false);
  });
});

describe("AidSponsorReportSchema", () => {
  const shared = {
    ...baseReport,
    status: "shared" as const,
    fileId: "file-report-1",
    sharedByStaffProfileId: "stf-1",
    sharedAt: T2,
    updatedAt: T2,
  };

  it("accepts draft and shared reports", () => {
    const cases = [
      { ...baseReport, awardCount: 0, disbursedAmount: 0, periodEnd: baseReport.periodStart },
      shared,
    ];
    for (const row of cases) expect(AidSponsorReportSchema.safeParse(row).success).toBe(true);
  });

  it("rejects missing file or sharer, inverted period, learnerIds, and bad timestamps", () => {
    const bad = [
      { ...shared, fileId: null },
      { ...shared, sharedByStaffProfileId: null },
      { ...shared, sharedAt: null },
      { ...baseReport, fileId: "file-draft-1" },
      { ...baseReport, sharedByStaffProfileId: "stf-1" },
      { ...baseReport, sharedAt: T2 },
      { ...baseReport, periodEnd: "2026-03-31" },
      { ...baseReport, awardCount: -1 },
      { ...baseReport, disbursedAmount: -1 },
      { ...baseReport, updatedAt: T0 },
      { ...baseReport, learnerIds: ["lrn-1"] },
    ];
    for (const row of bad) expect(AidSponsorReportSchema.safeParse(row).success).toBe(false);
  });
});

describe("AidEligibilityMatchSchema", () => {
  it("accepts pending and decided eligibility matches", () => {
    const cases = [
      baseMatch,
      { ...baseMatch, reasons: null },
      { ...baseMatch, decision: "accepted", decidedByStaffProfileId: "stf-1", decidedAt: T1 },
      { ...baseMatch, decision: "rejected", decidedByStaffProfileId: "stf-1", decidedAt: T2 },
    ];
    for (const row of cases) expect(AidEligibilityMatchSchema.safeParse(row).success).toBe(true);
  });

  it("rejects bad aiGenerated, programme lists, decision fields, and extra keys", () => {
    const bad = [
      { ...baseMatch, aiGenerated: false },
      { ...baseMatch, suggestedProgrammeIds: [] },
      { ...baseMatch, suggestedProgrammeIds: ["p1", "p2", "p3", "p4", "p5", "p6"] },
      { ...baseMatch, suggestedProgrammeIds: ["p1", "p1"] },
      { ...baseMatch, reasons: [] },
      { ...baseMatch, reasons: ["r1", "r2", "r3", "r4", "r5", "r6"] },
      { ...baseMatch, reasons: ["   "] },
      { ...baseMatch, decision: "accepted", decidedByStaffProfileId: null, decidedAt: T2 },
      { ...baseMatch, decision: "rejected", decidedByStaffProfileId: "stf-1", decidedAt: null },
      { ...baseMatch, decision: "pending", decidedByStaffProfileId: "stf-1", decidedAt: T2 },
      { ...baseMatch, decision: "accepted", decidedByStaffProfileId: "stf-1", decidedAt: T0 },
      { ...baseMatch, extra: true },
    ];
    for (const row of bad) expect(AidEligibilityMatchSchema.safeParse(row).success).toBe(false);
  });
});
