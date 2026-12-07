import {
  PERSON,
  ROLE_PROFILES,
  STAFF_EMPLOYMENT,
  STAFF_PAY_IDS,
  STAGE5_PAY_IDS,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useBankPaymentFiles,
  usePayRun,
  usePayRuns,
  usePayrollAnomalyFlags,
  usePayrollRulePacks,
  usePayslip,
  usePayslips,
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
const rvTomEmployment = STAFF_EMPLOYMENT.rvTom;
const rvTomSlip = STAFF_PAY_IDS[rvTomEmployment].slip;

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
});
