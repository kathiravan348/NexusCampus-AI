import {
  PERSON,
  ROLE_PROFILES,
  STAFF_EMPLOYMENT,
  STAFF_PAY_IDS,
  STAGE5_PAY_IDS,
  TENANT,
  USER,
  mockDb,
  resetMockDb,
} from "@nexus/mocks";
import { getCached } from "@nexus/offline";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PERSIST_CACHE_KEY,
  useApprovePayRun,
  useBankPaymentFiles,
  useCalculatePayRun,
  useCancelPayRun,
  useDecideAnomalyFlag,
  useMe,
  usePayPayRun,
  usePayRun,
  usePayRuns,
  usePayrollAnomalyFlags,
  usePayrollRulePacks,
  usePayslip,
  usePayslipFileLink,
  usePayslips,
  usePublishPayslips,
  useSalaryStructures,
  useStatutoryFilings,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

const rvTomProfile = ROLE_PROFILES.find(
  (p) => p.personId === PERSON.rvTom && p.kind === "staff",
)?.id;
if (!rvTomProfile) throw new Error("Missing Riverside Tom staff profile");

const rvPaidRun = STAGE5_PAY_IDS[TENANT.riverside].paidRun;
const rvPreviewRun = STAGE5_PAY_IDS[TENANT.riverside].otherRun;
const rvTomEmployment = STAFF_EMPLOYMENT.rvTom;
const rvTomSlip = STAFF_PAY_IDS[rvTomEmployment].slip;
const T = { timeout: 5000 };

describe("M48 hooks", () => {
  it("loads all M48 payroll endpoints for Riverside admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        rulePacks: usePayrollRulePacks(),
        structures: useSalaryStructures(),
        structuresByEmp: useSalaryStructures(rvTomEmployment),
        payRuns: usePayRuns(),
        payRun: usePayRun(rvPaidRun),
        noPayRun: usePayRun(null),
        payslips: usePayslips(),
        payslipsByRun: usePayslips(rvPaidRun),
        payslipsByStaff: usePayslips(null, rvTomProfile),
        payslipsBoth: usePayslips(rvPaidRun, rvTomProfile),
        payslip: usePayslip(rvTomSlip),
        noPayslip: usePayslip(null),
        filings: useStatutoryFilings(),
        bankFiles: useBankPaymentFiles(),
        bankFilesByRun: useBankPaymentFiles(rvPaidRun),
        anomalyFlags: usePayrollAnomalyFlags(),
        anomalyFlagsByRun: usePayrollAnomalyFlags(rvPaidRun),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.rulePacks.data?.total).toBe(4);
        expect(r.structures.data?.total).toBe(3);
        expect(r.structuresByEmp.data?.items).toHaveLength(1);
        expect(r.payRuns.data?.total).toBe(2);
        expect(r.payRun.data?.id).toBe(rvPaidRun);
        expect(r.noPayRun.fetchStatus).toBe("idle");
        expect(r.payslips.data?.total).toBe(3);
        expect(r.payslipsByRun.data?.items).toHaveLength(3);
        expect(r.payslipsByStaff.data?.items).toHaveLength(1);
        expect(r.payslipsBoth.data?.items).toHaveLength(1);
        expect(r.payslip.data?.id).toBe(rvTomSlip);
        expect(r.noPayslip.fetchStatus).toBe("idle");
        expect(r.filings.data?.total).toBe(1);
        expect(r.bankFiles.data?.total).toBe(1);
        expect(r.bankFilesByRun.data?.items).toHaveLength(1);
        expect(r.anomalyFlags.data?.total).toBe(1);
        expect(r.anomalyFlagsByRun.data?.items).toHaveLength(1);
      },
      { timeout: 5000 },
    );
  });

  it("loads only own published payslips for a Riverside teacher", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvTom });
    const { result } = renderHook(
      () => ({
        payslips: usePayslips(),
        payslipsFiltered: usePayslips(rvPaidRun, rvTomProfile),
        payslip: usePayslip(rvTomSlip),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.payslips.data?.items).toHaveLength(1);
        expect(r.payslips.data?.items[0]?.id).toBe(rvTomSlip);
        expect(r.payslipsFiltered.data?.items).toHaveLength(1);
        expect(r.payslip.data?.staffEmploymentId).toBe(rvTomEmployment);
      },
      { timeout: 5000 },
    );
  });

  it("keeps every M48 payroll query out of the persisted cache (PERSIST_CACHE_KEY)", async () => {
    const scope = { tenantId: TENANT.riverside, userId: USER.rvHelen };
    signInAs({ ...ADMIN, ...scope });
    const db = freshDb();
    const { result } = renderHook(
      () => ({
        me: useMe(),
        rulePacks: usePayrollRulePacks(),
        structures: useSalaryStructures(),
        payRuns: usePayRuns(),
        payRun: usePayRun(rvPaidRun),
        payslips: usePayslips(),
        payslip: usePayslip(rvTomSlip),
        filings: useStatutoryFilings(),
        bankFiles: useBankPaymentFiles(),
        anomalyFlags: usePayrollAnomalyFlags(),
      }),
      { wrapper: wrapper({ db, persistThrottleMs: 0 }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.me.isSuccess).toBe(true);
        expect(r.rulePacks.isSuccess).toBe(true);
        expect(r.structures.isSuccess).toBe(true);
        expect(r.payRuns.isSuccess).toBe(true);
        expect(r.payRun.isSuccess).toBe(true);
        expect(r.payslips.isSuccess).toBe(true);
        expect(r.payslip.isSuccess).toBe(true);
        expect(r.filings.isSuccess).toBe(true);
        expect(r.bankFiles.isSuccess).toBe(true);
        expect(r.anomalyFlags.isSuccess).toBe(true);
      },
      { timeout: 5000 },
    );

    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          scope,
          PERSIST_CACHE_KEY,
        );
        const queries = cached?.data.clientState.queries ?? [];
        expect(queries.some((q) => JSON.stringify(q.queryKey).includes('"me"'))).toBe(true);
        const serialized = JSON.stringify(queries);
        expect(serialized).not.toContain('"m48"');
        expect(serialized).not.toContain("payslips");
        expect(serialized).not.toContain("pay-runs");
      },
      { timeout: 5000 },
    );
  });
});

function seedDraftPayRun() {
  const baseRun = mockDb.payRuns.find((r) => r.id === rvPreviewRun)!;
  const baseSlip = mockDb.payslips.find((s) => s.id === rvTomSlip)!;
  const baseFlag = mockDb.payrollAnomalyFlags.find((f) => f.tenantId === TENANT.riverside)!;
  const runId = "pay-run-rv-svc-draft";
  const flagId = "pay-anomaly-rv-svc-crit";
  mockDb.payRuns.push({
    ...baseRun,
    id: runId,
    status: "draft",
    staffCount: 0,
    grossTotal: 0,
    deductionTotal: 0,
    netTotal: 0,
  });
  mockDb.payslips.push({
    ...baseSlip,
    id: "payslip-rv-svc-tom",
    payRunId: runId,
    publishedAt: null,
  });
  mockDb.payrollAnomalyFlags.push({
    ...baseFlag,
    id: flagId,
    payRunId: runId,
    severity: "critical",
    resolution: "open",
    resolvedByStaffProfileId: null,
    resolvedAt: null,
    resolutionNote: null,
  });
  return { runId, flagId };
}

describe("M48 write and payslip file link hooks (L0 online only)", () => {
  it("runs calculate, decide flag, approve, publish, pay and cancel and refreshes queries", async () => {
    const { runId, flagId } = seedDraftPayRun();
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        payRuns: usePayRuns(),
        payRun: usePayRun(runId),
        previewRun: usePayRun(rvPreviewRun),
        payslips: usePayslips(runId),
        flags: usePayrollAnomalyFlags(runId),
        calculate: useCalculatePayRun(),
        decide: useDecideAnomalyFlag(),
        approve: useApprovePayRun(),
        publish: usePublishPayslips(),
        pay: usePayPayRun(),
        cancel: useCancelPayRun(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => expect(result.current.payRun.data?.status).toBe("draft"), T);

    await act(async () => {
      const r = result.current;
      expect(await r.calculate.mutateAsync({ payRunId: runId })).toMatchObject({
        status: "calculated",
        staffCount: 1,
      });
      const f = await r.decide.mutateAsync({
        flagId,
        input: { resolution: "dismissed", note: "Approved variance." },
      });
      expect(f.resolution).toBe("dismissed");
      expect((await r.approve.mutateAsync({ payRunId: runId })).status).toBe("approved");
      expect((await r.publish.mutateAsync({ payRunId: runId })).items[0]?.publishedAt).toBeTruthy();
      expect((await r.pay.mutateAsync({ payRunId: runId })).status).toBe("paid");
      expect((await r.cancel.mutateAsync({ payRunId: rvPreviewRun })).status).toBe("cancelled");
    });
    await waitFor(() => {
      const r = result.current;
      expect(r.payRun.data?.status).toBe("paid");
      expect(r.payRuns.data?.items).toContainEqual(
        expect.objectContaining({ id: runId, status: "paid" }),
      );
      expect(r.flags.data?.items[0]?.resolution).toBe("dismissed");
      expect(r.payslips.data?.items[0]?.publishedAt).not.toBeNull();
      expect(r.previewRun.data?.status).toBe("cancelled");
    }, T);
  });

  it("fetches a payslip file link without persisting it and blocks writes when offline", async () => {
    const scope = { tenantId: TENANT.riverside, userId: USER.rvTom };
    signInAs({ ...ADMIN, ...scope });
    const db = freshDb();
    const { result } = renderHook(
      () => ({ me: useMe(), fileLink: usePayslipFileLink(), calculate: useCalculatePayRun() }),
      { wrapper: wrapper({ db, persistThrottleMs: 0 }) },
    );
    await waitFor(() => expect(result.current.me.isSuccess).toBe(true), T);

    let url = "";
    await act(async () => {
      url = (await result.current.fileLink.mutateAsync(rvTomSlip)).url;
      expect(url).toMatch(/^https:\/\/storage\.invalid\/files\/[0-9a-f-]+$/);
    });
    await waitFor(async () => {
      const cached = await getCached(db, scope, PERSIST_CACHE_KEY);
      expect(cached).not.toBeNull();
      expect(JSON.stringify(cached)).not.toContain(url);
      expect(JSON.stringify(cached)).not.toContain("storage.invalid");
    }, T);

    const reachable = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const requests = vi.spyOn(globalThis, "fetch");
    try {
      await expect(
        result.current.calculate.mutateAsync({ payRunId: rvPreviewRun }),
      ).rejects.toThrow("Connect to save");
      expect(requests).not.toHaveBeenCalled();
    } finally {
      requests.mockRestore();
      reachable.mockRestore();
    }
  });
});
