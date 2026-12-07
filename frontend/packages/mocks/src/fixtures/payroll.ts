import type { PayrollRulePack, PayRun, Payslip, SalaryStructure } from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { TENANT } from "./ids";
import { DEMO_PAYROLL_RULE_PACK_ID, STAFF_PAY_IDS, STAGE5_PAY_IDS } from "./ids-stage5-pay";
import { CREATED_AT, INSTITUTIONS, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT };
const basicCode = "BASIC";
const deductionCode = "DEMO_WITHHOLDING";
const withholdingPercent = 10;
const paidPeriodStart = "2026-10-01";
const paidPeriodEnd = "2026-10-31";

const rulePackIds = DEMO_PAYROLL_RULE_PACK_ID;
type Country = keyof typeof rulePackIds;
type PayTenant = keyof typeof STAGE5_PAY_IDS;

export const PAYROLL_RULE_PACKS: readonly PayrollRulePack[] = (
  Object.keys(rulePackIds) as Country[]
).map((countryCode) => ({
  id: rulePackIds[countryCode],
  countryCode,
  version: 1,
  effectiveFrom: "2026-09-01",
  effectiveTo: null,
  source: "Fictional demo payroll rules for illustration.",
  demo: true,
  components: [
    { code: basicCode, name: "Basic pay", kind: "earning", basis: "fixed", taxable: true },
    {
      code: deductionCode,
      name: "Demo withholding",
      kind: "deduction",
      basis: "percent_of_basic",
      taxable: false,
    },
  ],
  createdAt: CREATED_AT,
}));

const monthlyBasic = {
  [TENANT.littleSteps]: 4_800_000,
  [TENANT.riverside]: 280_000,
  [TENANT.northbridge]: 490_000,
  [TENANT.apex]: 5_000_000,
  [TENANT.harmony]: 350_000,
} satisfies Record<PayTenant, number>;

function hasStaffPayIds(id: string): id is keyof typeof STAFF_PAY_IDS {
  return Object.hasOwn(STAFF_PAY_IDS, id);
}

const payroll = INSTITUTIONS.map((institution) => {
  const { tenantId, locale } = institution;
  const pack = PAYROLL_RULE_PACKS.find(({ countryCode }) => countryCode === locale.country);
  if (!pack) throw new Error(`Missing demo payroll rule pack for ${locale.country}`);
  const employments = STAFF_EMPLOYMENTS.filter((employment) => employment.tenantId === tenantId);
  const approver = employments.find((employment) => employment.lineManagerStaffProfileId === null);
  if (!approver) throw new Error(`Missing demo payroll approver for ${tenantId}`);

  const employees = employments.flatMap((employment) => {
    if (!hasStaffPayIds(employment.id)) return [];
    const base = monthlyBasic[tenantId];
    const basic = employment.id === approver.id ? base + base / 5 : base;
    return [{ employment, ids: STAFF_PAY_IDS[employment.id], basic }];
  });

  return { institution, locale, pack, approver, employees, ids: STAGE5_PAY_IDS[tenantId] };
});

export const SALARY_STRUCTURES: readonly SalaryStructure[] = payroll.flatMap(
  ({ institution, locale, pack, employees }) =>
    employees.map(({ employment, ids, basic }) => ({
      id: ids.structure,
      tenantId: institution.tenantId,
      staffEmploymentId: employment.id,
      rulePackId: pack.id,
      currency: locale.currency,
      effectiveFrom: paidPeriodStart,
      lines: [
        { componentCode: basicCode, amount: basic },
        { componentCode: deductionCode, percent: withholdingPercent },
      ],
      ...stamps,
    })),
);

export const PAYSLIPS: readonly Payslip[] = payroll.flatMap(
  ({ institution, ids, locale, employees }) =>
    employees.map(({ employment, ids: staffIds, basic }) => {
      const deductions = (basic * withholdingPercent) / 100;
      return {
        id: staffIds.slip,
        tenantId: institution.tenantId,
        payRunId: ids.paidRun,
        staffEmploymentId: employment.id,
        currency: locale.currency,
        lines: [
          { componentCode: basicCode, kind: "earning", amount: basic },
          { componentCode: deductionCode, kind: "deduction", amount: deductions },
        ],
        gross: basic,
        deductions,
        net: basic - deductions,
        paidDays: 31,
        lossOfPayDays: 0,
        bankAccountLast4: employment.bankAccountLast4,
        file: staffIds.file,
        publishedAt: "2026-10-31T16:00:00Z",
        createdAt: CREATED_AT,
      };
    }),
);

const previewStatuses: Record<PayTenant, PayRun["status"] | null> = {
  [TENANT.littleSteps]: "draft",
  [TENANT.riverside]: "calculated",
  [TENANT.northbridge]: "approved",
  [TENANT.apex]: "cancelled",
  [TENANT.harmony]: null,
};

export const PAY_RUNS: readonly PayRun[] = payroll.flatMap(({ institution, ids, approver }) => {
  const slips = PAYSLIPS.filter((slip) => slip.payRunId === ids.paidRun);
  const totals = {
    staffCount: slips.length,
    grossTotal: slips.reduce((sum, slip) => sum + slip.gross, 0),
    deductionTotal: slips.reduce((sum, slip) => sum + slip.deductions, 0),
    netTotal: slips.reduce((sum, slip) => sum + slip.net, 0),
  };
  const paid: PayRun = {
    id: ids.paidRun,
    tenantId: institution.tenantId,
    institutionId: institution.id,
    periodStart: paidPeriodStart,
    periodEnd: paidPeriodEnd,
    payDate: paidPeriodEnd,
    currency: institution.locale.currency,
    status: "paid",
    ...totals,
    approvedByStaffProfileId: approver.staffProfileId,
    approvedAt: "2026-10-28T10:00:00Z",
    ...stamps,
  };
  const status = previewStatuses[institution.tenantId];
  if (status === null || !("otherRun" in ids)) return [paid];

  const calculated = status === "calculated" || status === "approved";
  const preview: PayRun = {
    ...paid,
    id: ids.otherRun,
    periodStart: "2026-11-01",
    periodEnd: "2026-11-30",
    payDate: "2026-11-30",
    status,
    staffCount: calculated ? totals.staffCount : 0,
    grossTotal: calculated ? totals.grossTotal : 0,
    deductionTotal: calculated ? totals.deductionTotal : 0,
    netTotal: calculated ? totals.netTotal : 0,
    approvedByStaffProfileId: status === "approved" ? approver.staffProfileId : null,
    approvedAt: status === "approved" ? "2026-11-27T10:00:00Z" : null,
  };
  return [paid, preview];
});
