import { describe, expect, it } from "vitest";
import {
  AnomalyFlagDecisionInputSchema,
  BankPaymentFileSchema,
  PayrollAnomalyFlagSchema,
  StatutoryFilingSchema,
  type AnomalyFlagDecisionInput,
  type BankPaymentFile,
  type PayrollAnomalyFlag,
  type StatutoryFiling,
} from "./payroll-outputs";

const createdAt = "2026-11-30T10:00:00.0001Z";
const updatedAt = "2026-11-30T10:00:00.0002Z";
const earlier = "2026-11-30T10:00:00Z";
const timestamps = { createdAt, updatedAt };
const file = "file-01";
const staffProfileId = "staff-01";

const draft: StatutoryFiling = {
  id: "filing-01",
  tenantId: "tenant-01",
  institutionId: "institution-01",
  countryCode: "IN",
  kind: "pf_ecr",
  rulePackId: "pack-01",
  periodStart: "2026-10-01",
  periodEnd: "2026-11-30",
  payRunIds: ["run-01", "run-02"],
  status: "draft",
  file: null,
  submittedByStaffProfileId: null,
  submittedAt: null,
  externalReference: null,
  rejectionNote: null,
  ...timestamps,
};

const generatedFiling: StatutoryFiling = { ...draft, status: "generated", file };
const submitted: StatutoryFiling = {
  ...generatedFiling,
  status: "submitted",
  submittedByStaffProfileId: staffProfileId,
  submittedAt: updatedAt,
};
const accepted: StatutoryFiling = {
  ...submitted,
  status: "accepted",
  externalReference: "receipt-01",
};
const rejected: StatutoryFiling = {
  ...submitted,
  status: "rejected",
  rejectionNote: "The portal requires a revised period.",
};

describe("StatutoryFilingSchema", () => {
  it.each([draft, generatedFiling, submitted, accepted, rejected])("accepts $status", (filing) => {
    expect(StatutoryFilingSchema.parse(filing)).toEqual(filing);
  });

  it.each([
    ["unknown key", { ...draft, extra: true }],
    ["generated without a file", { ...generatedFiling, file: null }],
    ["draft with a file", { ...draft, file }],
    ["storage path in place of file id", { ...generatedFiling, file: "payroll/filing.csv" }],
    ["draft with an external reference", { ...draft, externalReference: "receipt-01" }],
    ["generated with a reference", { ...generatedFiling, externalReference: "receipt-01" }],
    ["submitted without a person", { ...submitted, submittedByStaffProfileId: null }],
    ["submitted without a time", { ...submitted, submittedAt: null }],
    ["draft with a submission time", { ...draft, submittedAt: updatedAt }],
    ["rejected without a note", { ...rejected, rejectionNote: null }],
    ["accepted with a rejection note", { ...accepted, rejectionNote: "Wrong period." }],
    ["duplicate pay runs", { ...draft, payRunIds: ["run-01", "run-01"] }],
    ["period end before start", { ...draft, periodEnd: "2026-09-30" }],
    ["update before creation", { ...draft, updatedAt: earlier }],
  ])("rejects %s", (_description, filing) => {
    expect(StatutoryFilingSchema.safeParse(filing).success).toBe(false);
  });
});

const generatedBankFile: BankPaymentFile = {
  id: "payment-file-01",
  tenantId: "tenant-01",
  payRunId: "run-01",
  providerKey: "sample_bank",
  format: "csv",
  currency: "INR",
  lineCount: 2,
  totalAmount: 2_500_000,
  sha256: "abcdef01".repeat(8),
  file,
  status: "generated",
  downloadedByStaffProfileId: null,
  downloadedAt: null,
  ...timestamps,
};
const downloaded: BankPaymentFile = {
  ...generatedBankFile,
  status: "downloaded",
  downloadedByStaffProfileId: staffProfileId,
  downloadedAt: updatedAt,
};

describe("BankPaymentFileSchema", () => {
  it.each([
    generatedBankFile,
    downloaded,
    { ...downloaded, status: "confirmed_paid" },
    { ...generatedBankFile, status: "cancelled" },
  ])("accepts $status", (payment) => {
    expect(BankPaymentFileSchema.parse(payment)).toEqual(payment);
  });

  it.each([
    ["account number", { ...generatedBankFile, accountNumber: "123456789" }],
    ["IFSC", { ...generatedBankFile, ifsc: "TEST0001234" }],
    ["unknown key", { ...generatedBankFile, providerSecret: "example" }],
    ["downloaded without a person", { ...downloaded, downloadedByStaffProfileId: null }],
    ["downloaded without a time", { ...downloaded, downloadedAt: null }],
    ["cancelled with download details", { ...downloaded, status: "cancelled" }],
    ["upper-case hash", { ...generatedBankFile, sha256: generatedBankFile.sha256.toUpperCase() }],
    ["zero total", { ...generatedBankFile, totalAmount: 0 }],
    ["fractional total", { ...generatedBankFile, totalAmount: 1.5 }],
    ["file URL", { ...generatedBankFile, file: "https://example.invalid/file.csv" }],
    [
      "sub-millisecond update before creation",
      { ...generatedBankFile, createdAt: updatedAt, updatedAt: createdAt },
    ],
  ])("rejects %s", (_description, payment) => {
    expect(BankPaymentFileSchema.safeParse(payment).success).toBe(false);
  });

  it("accepts equivalent timestamps with different fractional precision", () => {
    const payment = {
      ...generatedBankFile,
      createdAt: "2026-11-30T10:00:00.000Z",
      updatedAt: earlier,
    };
    expect(BankPaymentFileSchema.parse(payment)).toEqual(payment);
  });
});

const open: PayrollAnomalyFlag = {
  id: "flag-01",
  tenantId: "tenant-01",
  payRunId: "run-01",
  payslipId: null,
  aiGenerated: true,
  kind: "missing_component",
  severity: "warning",
  reasons: [{ field: "components", detail: "The expected base component is missing." }],
  createdAt,
  resolution: "open",
  resolvedByStaffProfileId: null,
  resolvedAt: null,
  resolutionNote: null,
};
const confirmed: PayrollAnomalyFlag = {
  ...open,
  payslipId: "payslip-01",
  resolution: "confirmed_issue",
  resolvedByStaffProfileId: staffProfileId,
  resolvedAt: updatedAt,
};
const dismissed: PayrollAnomalyFlag = {
  ...confirmed,
  resolution: "dismissed",
  resolutionNote: "The component does not apply to this pay run.",
};

describe("PayrollAnomalyFlagSchema", () => {
  it.each([open, confirmed, dismissed])("accepts $resolution", (flag) => {
    expect(PayrollAnomalyFlagSchema.parse(flag)).toEqual(flag);
  });

  it.each([
    ["unknown key", { ...open, extra: true }],
    ["unknown reason key", { ...open, reasons: [{ ...open.reasons[0], extra: true }] }],
    ["missing AI label", { ...open, aiGenerated: false }],
    ["no reasons", { ...open, reasons: [] }],
    ["resolved without a person", { ...confirmed, resolvedByStaffProfileId: null }],
    ["resolved without a time", { ...confirmed, resolvedAt: null }],
    ["open with resolution details", { ...confirmed, resolution: "open" }],
    ["resolved before creation", { ...confirmed, resolvedAt: earlier }],
    ["dismissed without a note", { ...dismissed, resolutionNote: null }],
    ["dismissed with a blank note", { ...dismissed, resolutionNote: "   " }],
  ])("rejects %s", (_description, flag) => {
    expect(PayrollAnomalyFlagSchema.safeParse(flag).success).toBe(false);
  });
});

describe("AnomalyFlagDecisionInputSchema", () => {
  const confirmedInput: AnomalyFlagDecisionInput = { resolution: "confirmed_issue", note: null };
  const confirmedWithNote: AnomalyFlagDecisionInput = {
    resolution: "confirmed_issue",
    note: "Verified missing allowance.",
  };
  const dismissedInput: AnomalyFlagDecisionInput = {
    resolution: "dismissed",
    note: "Expected variation for this period.",
  };

  it.each([confirmedInput, confirmedWithNote, dismissedInput])("accepts $resolution", (input) => {
    expect(AnomalyFlagDecisionInputSchema.parse(input)).toEqual(input);
  });

  it("trims whitespace around the note", () => {
    expect(
      AnomalyFlagDecisionInputSchema.parse({ resolution: "dismissed", note: "  Reviewed.  " }),
    ).toEqual({ resolution: "dismissed", note: "Reviewed." });
  });

  it.each([
    ["unknown key", { ...confirmedInput, extra: true }],
    ["open resolution", { resolution: "open", note: null }],
    ["dismissed without a note", { resolution: "dismissed", note: null }],
    ["dismissed with a blank note", { resolution: "dismissed", note: "   " }],
    ["confirmed with an empty note", { resolution: "confirmed_issue", note: "" }],
    ["confirmed with a blank note", { resolution: "confirmed_issue", note: "   " }],
    ["note over 500 characters", { resolution: "dismissed", note: "x".repeat(501) }],
  ])("rejects %s", (_description, input) => {
    expect(AnomalyFlagDecisionInputSchema.safeParse(input).success).toBe(false);
  });
});
