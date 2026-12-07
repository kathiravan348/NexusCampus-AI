import type { BankPaymentFile, PayrollAnomalyFlag, StatutoryFiling } from "@nexus/contracts";
import { TENANT } from "./ids";
import { STAGE5_PAY_IDS } from "./ids-stage5-pay";
import { PAY_RUNS, PAYROLL_RULE_PACKS, PAYSLIPS } from "./payroll";
import { CREATED_AT, INSTITUTIONS, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT };
type PayTenant = keyof typeof STAGE5_PAY_IDS;

const paidRuns = INSTITUTIONS.map(({ tenantId, locale }) => {
  const ids = STAGE5_PAY_IDS[tenantId];
  const run = PAY_RUNS.find(({ id }) => id === ids.paidRun);
  if (!run?.approvedByStaffProfileId) {
    throw new Error(`Missing approved demo pay run for ${tenantId}`);
  }
  const pack = PAYROLL_RULE_PACKS.find(({ countryCode }) => countryCode === locale.country);
  if (!pack) throw new Error(`Missing demo payroll rule pack for ${locale.country}`);
  return {
    ids,
    tenantId,
    run,
    pack,
    payrollOfficer: run.approvedByStaffProfileId,
  };
});

const filingStatuses = {
  [TENANT.littleSteps]: "draft",
  [TENANT.riverside]: "generated",
  [TENANT.northbridge]: "submitted",
  [TENANT.apex]: "accepted",
  [TENANT.harmony]: "rejected",
} satisfies Record<PayTenant, StatutoryFiling["status"]>;

export const STATUTORY_FILINGS: readonly StatutoryFiling[] = paidRuns.map(
  ({ ids, tenantId, run, pack, payrollOfficer }) => {
    const status = filingStatuses[tenantId];
    const submitted = status === "submitted" || status === "accepted" || status === "rejected";
    return {
      id: ids.filing,
      tenantId,
      institutionId: run.institutionId,
      countryCode: pack.countryCode,
      kind: "monthly_withholding",
      rulePackId: pack.id,
      periodStart: run.periodStart,
      periodEnd: run.periodEnd,
      payRunIds: [run.id],
      status,
      file: "filingFile" in ids ? ids.filingFile : null,
      submittedByStaffProfileId: submitted ? payrollOfficer : null,
      submittedAt: submitted ? "2026-11-06T10:00:00Z" : null,
      externalReference: null,
      rejectionNote:
        status === "rejected" ? "The demo filing requires a revised period label." : null,
      ...stamps,
    };
  },
);

const bankScenarios = {
  [TENANT.littleSteps]: {
    status: "generated",
    sha256: "ec1488a739df1d37bc9391fc29f1831557a62a5f578f39258a7966200432dc60",
  },
  [TENANT.riverside]: {
    status: "generated",
    sha256: "02d968555d53a2f13996077ee4bf10d680082b799540f1964ddba05a9ec8c90c",
  },
  [TENANT.northbridge]: {
    status: "downloaded",
    sha256: "c09f140859c2931319a6634a61b902789bcab77d80c122dfbdefd04b2c749283",
  },
  [TENANT.apex]: {
    status: "confirmed_paid",
    sha256: "197579b46cc893afc9042f6085304746ff5d933db549908a73a6f7d25b5c5f60",
  },
  [TENANT.harmony]: {
    status: "cancelled",
    sha256: "ca1488a739df1d37bc9391fc29f1831557a62a5f578f39258a7966200432dc60",
  },
} satisfies Record<PayTenant, Pick<BankPaymentFile, "status" | "sha256">>;

export const BANK_PAYMENT_FILES: readonly BankPaymentFile[] = paidRuns.map(
  ({ ids, tenantId, run, payrollOfficer }) => {
    const scenario = bankScenarios[tenantId];
    const downloaded = scenario.status === "downloaded" || scenario.status === "confirmed_paid";
    return {
      id: ids.bankFile,
      tenantId,
      payRunId: run.id,
      providerKey: "demo",
      format: "csv",
      currency: run.currency,
      lineCount: run.staffCount,
      totalAmount: run.netTotal,
      file: ids.bankArtifact,
      ...scenario,
      downloadedByStaffProfileId: downloaded ? payrollOfficer : null,
      downloadedAt: downloaded ? "2026-10-30T10:00:00Z" : null,
      ...stamps,
    };
  },
);

const anomalyScenarios = {
  [TENANT.littleSteps]: {
    resolution: "open",
    kind: "pay_jump",
    severity: "warning",
    reasons: [{ field: "gross", detail: "Review gross against the prior period." }],
  },
  [TENANT.riverside]: {
    resolution: "confirmed_issue",
    kind: "missing_component",
    severity: "warning",
    reasons: [{ field: "lines", detail: "Review the component codes in lines." }],
  },
  [TENANT.northbridge]: {
    resolution: "dismissed",
    kind: "statutory_mismatch",
    severity: "info",
    reasons: [{ field: "deductions", detail: "Review deductions against the rule pack." }],
  },
  [TENANT.apex]: {
    resolution: "open",
    kind: "duplicate_payee",
    severity: "warning",
    reasons: [{ field: "staffEmploymentId", detail: "Check staffEmploymentId for repeats." }],
  },
  [TENANT.harmony]: {
    resolution: "open",
    kind: "other",
    severity: "info",
    reasons: [{ field: "paidDays", detail: "Review paidDays against the payroll period." }],
  },
} satisfies Record<
  PayTenant,
  Pick<PayrollAnomalyFlag, "resolution" | "kind" | "severity" | "reasons">
>;

export const PAYROLL_ANOMALY_FLAGS: readonly PayrollAnomalyFlag[] = paidRuns.map(
  ({ ids, tenantId, run, payrollOfficer }) => {
    const scenario = anomalyScenarios[tenantId];
    const resolved = scenario.resolution !== "open";
    return {
      id: ids.anomaly,
      tenantId,
      payRunId: run.id,
      payslipId: PAYSLIPS.find(({ payRunId }) => payRunId === run.id)?.id ?? null,
      aiGenerated: true,
      createdAt: CREATED_AT,
      ...scenario,
      resolvedByStaffProfileId: resolved ? payrollOfficer : null,
      resolvedAt: resolved ? "2026-10-29T12:00:00Z" : null,
      resolutionNote: scenario.resolution === "dismissed" ? "Payroll verified deductions." : null,
    };
  },
);
