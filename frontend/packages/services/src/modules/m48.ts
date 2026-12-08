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
import { useQuery, type QueryKey } from "@tanstack/react-query";
import type { ApiClient } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { NO_PERSIST, useServices } from "../query";

/* M48 payroll — L0: online only, never persisted on the device (V-2, D165). */

const all = { pageSize: PAGE_SIZE_MAX };
const PayrollRulePackPage = pageSchema(PayrollRulePackSchema);
const SalaryStructurePage = pageSchema(SalaryStructureSchema);
const PayRunPage = pageSchema(PayRunSchema);
const PayslipPage = pageSchema(PayslipSchema);
const StatutoryFilingPage = pageSchema(StatutoryFilingSchema);
const BankPaymentFilePage = pageSchema(BankPaymentFileSchema);
const PayrollAnomalyFlagPage = pageSchema(PayrollAnomalyFlagSchema);

/** Online-only query for the signed-in user, kept out of the persisted cache. */
function useL0Query<T>(
  key: (s: KeyScope) => QueryKey,
  fetch: (client: ApiClient, signal: AbortSignal) => Promise<T>,
  enabled = true,
) {
  const { client, scope } = useServices();
  return useQuery({
    queryKey: scope ? key(scope) : ["signed-out"],
    queryFn: ({ signal }) => fetch(client, signal),
    enabled: scope !== null && enabled,
    meta: NO_PERSIST,
  });
}

export function usePayrollRulePacks() {
  return useL0Query(
    (s) => queryKeys.m48.payrollRulePacks(s),
    (c, signal) => c.get("/payroll-rule-packs", PayrollRulePackPage, all, { signal }),
  );
}

export function useSalaryStructures(staffEmploymentId: string | null = null) {
  const query = staffEmploymentId === null ? all : { ...all, staffEmploymentId };
  return useL0Query(
    (s) => queryKeys.m48.salaryStructures(s, staffEmploymentId),
    (c, signal) => c.get("/salary-structures", SalaryStructurePage, query, { signal }),
  );
}

export function usePayRuns() {
  return useL0Query(
    (s) => queryKeys.m48.payRuns(s),
    (c, signal) => c.get("/pay-runs", PayRunPage, all, { signal }),
  );
}

export function usePayRun(payRunId: string | null) {
  const path = `/pay-runs/${encodeURIComponent(payRunId ?? "")}`;
  return useL0Query(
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
  return useL0Query(
    (s) => queryKeys.m48.payslips(s, payRunId, staffProfileId),
    (c, signal) => c.get("/payslips", PayslipPage, query, { signal }),
  );
}

export function usePayslip(payslipId: string | null) {
  const path = `/payslips/${encodeURIComponent(payslipId ?? "")}`;
  return useL0Query(
    (s) => queryKeys.m48.payslip(s, payslipId),
    (c, signal) => c.get(path, PayslipSchema, undefined, { signal }),
    payslipId !== null,
  );
}

export function useStatutoryFilings() {
  return useL0Query(
    (s) => queryKeys.m48.statutoryFilings(s),
    (c, signal) => c.get("/statutory-filings", StatutoryFilingPage, all, { signal }),
  );
}

export function useBankPaymentFiles(payRunId: string | null = null) {
  const query = payRunId === null ? all : { ...all, payRunId };
  return useL0Query(
    (s) => queryKeys.m48.bankPaymentFiles(s, payRunId),
    (c, signal) => c.get("/bank-payment-files", BankPaymentFilePage, query, { signal }),
  );
}

export function usePayrollAnomalyFlags(payRunId: string | null = null) {
  const query = payRunId === null ? all : { ...all, payRunId };
  return useL0Query(
    (s) => queryKeys.m48.payrollAnomalyFlags(s, payRunId),
    (c, signal) => c.get("/payroll-anomaly-flags", PayrollAnomalyFlagPage, query, { signal }),
  );
}
