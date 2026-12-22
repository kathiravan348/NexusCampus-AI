import { BI_NL_DRAFT, BI_REPORT, BI_SCHEDULE, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
  useReportDashboards,
  useReportDatasets,
  useReportDefinitions,
  useReportDrafts,
  useReportRuns,
  useReportSchedules,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

it("loads every M74 list with its filters", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const { result } = renderHook(
    () => ({
      datasets: useReportDatasets(),
      reports: useReportDefinitions({ datasetCode: "fee_collections" }),
      dashboards: useReportDashboards(),
      runs: useReportRuns({ status: "succeeded" }),
      schedules: useReportSchedules({ reportId: BI_REPORT.rvFees }),
      drafts: useReportDrafts({ decision: "pending" }),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(
    () => {
      const r = result.current;
      expect(r.datasets.data?.items.length).toBeGreaterThan(1);
      expect(r.reports.data?.items.map((row) => row.id)).toEqual([BI_REPORT.rvFees]);
      expect(r.dashboards.data?.total).toBe(0);
      expect(r.runs.data?.total).toBe(0);
      expect(r.schedules.data?.items.map((row) => row.id)).toEqual([BI_SCHEDULE.rvWeekly]);
      expect(r.drafts.data?.items.map((row) => row.id)).toEqual([BI_NL_DRAFT.pending]);
    },
    { timeout: 5000 },
  );
});
