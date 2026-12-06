import { describe, expect, it } from "vitest";
import {
  PayComponentSchema,
  PayrollRulePackSchema,
  PayRunSchema,
  PayslipSchema,
  SalaryStructureSchema,
  type PayComponent,
  type PayrollRulePack,
  type PayRun,
  type Payslip,
  type SalaryStructure,
} from "./index";

const createdAt = "2026-12-01T09:00:00Z";
const updatedAt = "2026-12-31T09:00:00Z";

const basic: PayComponent = {
  code: "BASIC",
  name: "Basic pay",
  kind: "earning",
  basis: "fixed",
  taxable: true,
};
const allowance: PayComponent = {
  code: "ALLOWANCE",
  name: "Allowance",
  kind: "earning",
  basis: "percent_of_basic",
  taxable: true,
};
const deduction: PayComponent = {
  code: "DEDUCTION",
  name: "Demo deduction",
  kind: "deduction",
  basis: "rule_pack",
  taxable: false,
};

const pack: PayrollRulePack = {
  id: "rule-pack-1",
  countryCode: "IN",
  version: 1,
  effectiveFrom: "2026-12-01",
  effectiveTo: null,
  source: "Fictional demo circular",
  demo: true,
  components: [basic, allowance, deduction],
  createdAt,
};

const salary: SalaryStructure = {
  id: "salary-1",
  tenantId: "tenant-1",
  staffEmploymentId: "employment-1",
  rulePackId: pack.id,
  currency: "INR",
  effectiveFrom: pack.effectiveFrom,
  lines: [
    { componentCode: basic.code, amount: 100_000 },
    { componentCode: allowance.code, percent: 12.35 },
  ],
  createdAt,
  updatedAt,
};

const draft: PayRun = {
  id: "pay-run-1",
  tenantId: salary.tenantId,
  institutionId: "institution-1",
  periodStart: "2026-12-01",
  periodEnd: "2026-12-31",
  payDate: "2027-01-01",
  currency: salary.currency,
  status: "draft",
  staffCount: 1,
  grossTotal: 112_350,
  deductionTotal: 12_350,
  netTotal: 100_000,
  approvedByStaffProfileId: null,
  approvedAt: null,
  createdAt,
  updatedAt,
};
const approval = { approvedByStaffProfileId: "payroll-staff-1", approvedAt: updatedAt };

const slip: Payslip = {
  id: "payslip-1",
  tenantId: salary.tenantId,
  payRunId: draft.id,
  staffEmploymentId: salary.staffEmploymentId,
  currency: salary.currency,
  lines: [
    { componentCode: basic.code, kind: "earning", amount: 100_000 },
    { componentCode: allowance.code, kind: "earning", amount: 12_350 },
    { componentCode: deduction.code, kind: "deduction", amount: 12_350 },
  ],
  gross: draft.grossTotal,
  deductions: draft.deductionTotal,
  net: draft.netTotal,
  paidDays: 30.5,
  lossOfPayDays: 0.5,
  bankAccountLast4: "0123",
  file: "payslip-file-1",
  publishedAt: updatedAt,
  createdAt,
};

describe("payroll rule packs", () => {
  it("accepts a demo pack and trims the source", () => {
    expect(PayrollRulePackSchema.parse({ ...pack, source: ` ${pack.source} ` })).toEqual(pack);
  });

  it.each(["A", "basic", "A-B"])("rejects invalid component code %s", (code) => {
    expect(PayComponentSchema.safeParse({ ...basic, code }).success).toBe(false);
  });

  it.each([
    { components: [basic, { ...allowance, code: basic.code }] },
    { components: [{ ...basic, description: "Unexpected" }] },
    { components: [] },
    { effectiveTo: pack.effectiveFrom },
    { version: 0 },
    { source: " " },
  ])("rejects invalid pack fields %j", (fields) => {
    expect(PayrollRulePackSchema.safeParse({ ...pack, ...fields }).success).toBe(false);
  });
});

describe("salary structures", () => {
  it("accepts fixed and percent lines, including zero values", () => {
    expect(SalaryStructureSchema.parse(salary)).toEqual(salary);
    const lines = [
      { componentCode: basic.code, amount: 0 },
      { componentCode: allowance.code, percent: 0 },
    ];
    expect(SalaryStructureSchema.safeParse({ ...salary, lines }).success).toBe(true);
  });

  it.each([
    { amount: 0, percent: 0 },
    {},
    { percent: 101 },
    { percent: 12.345 },
    { percent: 1e-9 },
    { amount: 100.5 },
    { amount: -1 },
    { amount: 100, label: "Unexpected" },
  ])("rejects invalid salary line fields %j", (fields) => {
    const lines = [{ componentCode: basic.code, ...fields }];
    expect(SalaryStructureSchema.safeParse({ ...salary, lines }).success).toBe(false);
  });

  it("rejects duplicate salary line codes", () => {
    const lines = [
      { componentCode: basic.code, amount: 0 },
      { componentCode: basic.code, percent: 0 },
    ];
    expect(SalaryStructureSchema.safeParse({ ...salary, lines }).success).toBe(false);
  });

  it("compares timestamps at their full precision", () => {
    const createdAt = "2026-12-01T09:00:00.0002Z";
    const updatedAt = "2026-12-01T09:00:00.0001Z";
    const reversed = { ...salary, createdAt, updatedAt };
    const ordered = { ...reversed, createdAt: "2026-12-01T09:00:00Z" };
    expect(SalaryStructureSchema.safeParse(reversed).success).toBe(false);
    expect(SalaryStructureSchema.parse(ordered)).toEqual(ordered);
  });
});

describe("pay runs", () => {
  it.each([
    draft,
    { ...draft, status: "calculated" },
    { ...draft, status: "approved", ...approval },
    { ...draft, status: "paid", ...approval },
    { ...draft, status: "cancelled" },
  ])("accepts a $status run", (run) => {
    expect(PayRunSchema.parse(run)).toEqual(run);
  });

  it.each([
    { periodEnd: "2027-01-01" },
    { periodStart: "2026-12-31", periodEnd: "2026-12-30" },
    { payDate: "2026-12-30" },
    { netTotal: 0 },
    { grossTotal: 0, netTotal: -draft.deductionTotal },
    { approvedAt: approval.approvedAt },
    { status: "cancelled", ...approval },
    { status: "approved", approvedAt: approval.approvedAt },
    { status: "paid", approvedByStaffProfileId: approval.approvedByStaffProfileId },
    { updatedAt: "2026-11-30T09:00:00Z" },
  ])("rejects invalid run fields %j", (fields) => {
    expect(PayRunSchema.safeParse({ ...draft, ...fields }).success).toBe(false);
  });
});

describe("payslips", () => {
  it("accepts a payslip with matching totals and an opaque file id", () => {
    expect(PayslipSchema.parse(slip)).toEqual(slip);
  });

  it("accepts null optional details", () => {
    const unpublished = { ...slip, file: null, publishedAt: null, bankAccountLast4: null };
    expect(PayslipSchema.parse(unpublished)).toEqual(unpublished);
  });

  it.each([
    { gross: slip.gross + 1, net: slip.net + 1 },
    { deductions: slip.deductions + 1, net: slip.net - 1 },
    { net: slip.net + 1 },
    { gross: 0, net: -slip.deductions, lines: [slip.lines[2]] },
    { paidDays: 1.25 },
    { paidDays: 1e-9 },
    { lossOfPayDays: 31.5 },
    { bankAccountLast4: "01234" },
    { file: "https://files.example.test/payslip" },
    { file: "t/tenant-1/payroll/file-1" },
    { bankAccountNumber: "000000000123" },
    { panNumber: "XXXXX0000X" },
    { extra: true },
    { lines: [{ componentCode: basic.code, kind: "employer_cost", amount: 1 }] },
  ])("rejects invalid payslip fields %j", (fields) => {
    expect(PayslipSchema.safeParse({ ...slip, ...fields }).success).toBe(false);
  });
});
