import { ESG_FX_REPORT, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
  useEsgCarbonReports,
  useEsgEmissionFactors,
  useEsgReportDrafts,
  useEsgResourceRecords,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

it("loads every M81 list with its filters", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const { result } = renderHook(
    () => ({
      records: useEsgResourceRecords({ category: "waste" }),
      factors: useEsgEmissionFactors({ activity: "electricity" }),
      reports: useEsgCarbonReports({ status: "approved" }),
      drafts: useEsgReportDrafts({ reportId: ESG_FX_REPORT.rvOctober }),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(
    () => {
      const r = result.current;
      expect(r.records.data?.total).toBe(3);
      expect(r.factors.data?.total).toBe(3);
      expect(r.reports.data?.total).toBe(1);
      expect(r.drafts.data?.total).toBe(1);
    },
    { timeout: 5000 },
  );
});
