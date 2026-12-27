import {
  BankPaymentFileSchema,
  FileLinkSchema,
  PAGE_SIZE_MAX,
  PayRunSchema,
  PayrollAnomalyFlagSchema,
  PayrollRulePackSchema,
  PayslipSchema,
  SalaryStructureSchema,
  StatutoryFilingSchema,
  pageSchema,
  type AnomalyFlagDecisionInput,
  type Page,
  type PayRun,
  type PayrollAnomalyFlag,
  type Payslip,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { ApiClient, Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders } from "../mutation";
import type { PageAsked } from "../pages";
import { NO_PERSIST, useScopedQuery, useServices } from "../query";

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
  keepPrevious = false,
) {
  return useScopedQuery(key, fetch, enabled, NO_PERSIST, { keepPrevious });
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

/** Payslips of a run or a person, the latest pay date first; one page of them when `page` is given. */
export function usePayslips(
  payRunId: string | null = null,
  staffProfileId: string | null = null,
  page: PageAsked | null = null,
) {
  const query = {
    ...(page ?? all),
    ...(payRunId !== null ? { payRunId } : {}),
    ...(staffProfileId !== null ? { staffProfileId } : {}),
  };
  return useL0Query(
    (s) => queryKeys.m48.payslips(s, payRunId, staffProfileId, page),
    (c, signal) => c.get("/payslips", PayslipPage, query, { signal }),
    true,
    page !== null,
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

/** Filings, the latest period first, a page at a time. */
export function useStatutoryFilings(page: PageAsked) {
  return useL0Query(
    (s) => queryKeys.m48.statutoryFilings(s, page),
    (c, signal) => c.get("/statutory-filings", StatutoryFilingPage, { ...page }, { signal }),
    true,
    true,
  );
}

/** Bank payment files, the newest first, a page at a time. */
export function useBankPaymentFiles(page: PageAsked) {
  return useL0Query(
    (s) => queryKeys.m48.bankPaymentFiles(s, page),
    (c, signal) => c.get("/bank-payment-files", BankPaymentFilePage, { ...page }, { signal }),
    true,
    true,
  );
}

export function usePayrollAnomalyFlags(payRunId: string | null = null) {
  const query = payRunId === null ? all : { ...all, payRunId };
  return useL0Query(
    (s) => queryKeys.m48.payrollAnomalyFlags(s, payRunId),
    (c, signal) => c.get("/payroll-anomaly-flags", PayrollAnomalyFlagPage, query, { signal }),
  );
}

const enc = encodeURIComponent;
const noBody = () => undefined;

const payRunPrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m48.payRuns(s).slice(0, -1),
];

const payslipPrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m48.payslips(s, null, null).slice(0, -4),
];

const anomalyFlagPrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m48.payrollAnomalyFlags(s, null).slice(0, -1),
];

const calculatePrefixes = (s: KeyScope): readonly QueryKey[] => [
  ...payRunPrefixes(s),
  ...payslipPrefixes(s),
  ...anomalyFlagPrefixes(s),
];

/** M48 writes (NEX-421, D165): online only (L0), never persisted, a new `Idempotency-Key` per call. */
function useM48Write<Input, Result>(
  path: (input: Input) => string,
  body: (input: Input) => unknown,
  schema: Parser<Result>,
  invalidateKeys: (scope: KeyScope) => readonly QueryKey[],
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    meta: NO_PERSIST,
    mutationFn: async (input: Input) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const result = await client.send("POST", path(input), body(input), schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all(
        invalidateKeys(scope).map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
      return result;
    },
  });
}

export function useCalculatePayRun() {
  return useM48Write<{ payRunId: string }, PayRun>(
    ({ payRunId }) => `/pay-runs/${enc(payRunId)}/calculate`,
    noBody,
    PayRunSchema,
    calculatePrefixes,
  );
}

export function useApprovePayRun() {
  return useM48Write<{ payRunId: string }, PayRun>(
    ({ payRunId }) => `/pay-runs/${enc(payRunId)}/approve`,
    noBody,
    PayRunSchema,
    payRunPrefixes,
  );
}

export function usePayPayRun() {
  return useM48Write<{ payRunId: string }, PayRun>(
    ({ payRunId }) => `/pay-runs/${enc(payRunId)}/pay`,
    noBody,
    PayRunSchema,
    payRunPrefixes,
  );
}

export function useCancelPayRun() {
  return useM48Write<{ payRunId: string }, PayRun>(
    ({ payRunId }) => `/pay-runs/${enc(payRunId)}/cancel`,
    noBody,
    PayRunSchema,
    payRunPrefixes,
  );
}

export function usePublishPayslips() {
  return useM48Write<{ payRunId: string }, Page<Payslip>>(
    ({ payRunId }) => `/pay-runs/${enc(payRunId)}/publish-payslips`,
    noBody,
    PayslipPage,
    payslipPrefixes,
  );
}

export function useDecideAnomalyFlag() {
  return useM48Write<{ flagId: string; input: AnomalyFlagDecisionInput }, PayrollAnomalyFlag>(
    ({ flagId }) => `/payroll-anomaly-flags/${enc(flagId)}/decision`,
    ({ input }) => input,
    PayrollAnomalyFlagSchema,
    anomalyFlagPrefixes,
  );
}

/** Requests a short-lived signed download link for a payslip; never cached or persisted (D126, D165). */
export function usePayslipFileLink() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    meta: NO_PERSIST,
    mutationFn: async (payslipId: string) => {
      if (!scope) throw new Error("Sign in before reading");
      return client.get(`/payslips/${enc(payslipId)}/file`, FileLinkSchema);
    },
  });
}
