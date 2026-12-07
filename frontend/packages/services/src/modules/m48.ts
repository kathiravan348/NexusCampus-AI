import {
  BankPaymentFileSchema,
  PAGE_SIZE_MAX,
  PayRunSchema,
  PayrollAnomalyFlagSchema,
  PayrollRulePackSchema,
  PayslipSchema,
  SalaryStructureSchema,
  StatutoryFilingSchema,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const PayrollRulePackPage = pageSchema(PayrollRulePackSchema);
const SalaryStructurePage = pageSchema(SalaryStructureSchema);
const PayRunPage = pageSchema(PayRunSchema);
const PayslipPage = pageSchema(PayslipSchema);
const StatutoryFilingPage = pageSchema(StatutoryFilingSchema);
const BankPaymentFilePage = pageSchema(BankPaymentFileSchema);
const PayrollAnomalyFlagPage = pageSchema(PayrollAnomalyFlagSchema);

export function usePayrollRulePacks() {
  return useScopedQuery(
    (s) => queryKeys.m48.payrollRulePacks(s),
    (c, signal) => c.get("/payroll-rule-packs", PayrollRulePackPage, all, { signal }),
  );
}

export function useSalaryStructures(staffEmploymentId: string | null = null) {
  const query = staffEmploymentId === null ? all : { ...all, staffEmploymentId };
  return useScopedQuery(
    (s) => queryKeys.m48.salaryStructures(s, staffEmploymentId),
    (c, signal) => c.get("/salary-structures", SalaryStructurePage, query, { signal }),
  );
}

export function usePayRuns() {
  return useScopedQuery(
    (s) => queryKeys.m48.payRuns(s),
    (c, signal) => c.get("/pay-runs", PayRunPage, all, { signal }),
  );
}

export function usePayRun(payRunId: string | null) {
  const path = `/pay-runs/${encodeURIComponent(payRunId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m48.payRun(s, payRunId),
    (c, signal) => c.get(path, PayRunSchema, undefined, { signal }),
    payRunId !== null,
  );
}

export function usePayslips(payRunId: string | null = null, staffProfileId: string | null = null) {
  const query = {
    ...all,
    ...(payRunId !== null ? { payRunId } : {}),
    ...(staffProfileId !== null ? { staffProfileId } : {}),
  };
  return useScopedQuery(
    (s) => queryKeys.m48.payslips(s, payRunId, staffProfileId),
    (c, signal) => c.get("/payslips", PayslipPage, query, { signal }),
  );
}

export function usePayslip(payslipId: string | null) {
  const path = `/payslips/${encodeURIComponent(payslipId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m48.payslip(s, payslipId),
    (c, signal) => c.get(path, PayslipSchema, undefined, { signal }),
    payslipId !== null,
  );
}

export function useStatutoryFilings() {
  return useScopedQuery(
    (s) => queryKeys.m48.statutoryFilings(s),
    (c, signal) => c.get("/statutory-filings", StatutoryFilingPage, all, { signal }),
  );
}

export function useBankPaymentFiles(payRunId: string | null = null) {
  const query = payRunId === null ? all : { ...all, payRunId };
  return useScopedQuery(
    (s) => queryKeys.m48.bankPaymentFiles(s, payRunId),
    (c, signal) => c.get("/bank-payment-files", BankPaymentFilePage, query, { signal }),
  );
}

export function usePayrollAnomalyFlags(payRunId: string | null = null) {
  const query = payRunId === null ? all : { ...all, payRunId };
  return useScopedQuery(
    (s) => queryKeys.m48.payrollAnomalyFlags(s, payRunId),
    (c, signal) => c.get("/payroll-anomaly-flags", PayrollAnomalyFlagPage, query, { signal }),
  );
}
