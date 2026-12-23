import {
  DashboardSchema,
  DatasetSchema,
  NlReportDraftSchema,
  ReportDefinitionSchema,
  ReportRunSchema,
  ReportScheduleSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  BI_DASHBOARD,
  BI_NL_DRAFT,
  BI_REPORT,
  BI_RUN,
  BI_SCHEDULE,
  TENANT,
  USER,
  roleId,
} from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const nb = TENANT.northbridge;
const ROUTES = {
  "/report-datasets": pageSchema(DatasetSchema),
  "/report-definitions": pageSchema(ReportDefinitionSchema),
  "/report-runs": pageSchema(ReportRunSchema),
  "/report-dashboards": pageSchema(DashboardSchema),
  "/report-schedules": pageSchema(ReportScheduleSchema),
  "/report-drafts": pageSchema(NlReportDraftSchema),
} as const;
const PATHS = Object.keys(ROUTES) as (keyof typeof ROUTES)[];
type Who = readonly [userId: string, tenantId: string];
const HELEN: Who = [USER.rvHelen, rv];
const TOM: Who = [USER.rvTom, rv];
const ROBERT: Who = [USER.nbRobert, nb];

const get = (path: string, [userId, tenantId]: Who = HELEN) =>
  fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
async function json(path: string, who?: Who): Promise<unknown> {
  const response = await get(path, who);
  expect(response.status, path).toBe(200);
  return response.json();
}
const datasets = async (who?: Who) =>
  ROUTES["/report-datasets"].parse(await json("/report-datasets", who)).items;
const reports = async (who?: Who, query = "") =>
  ROUTES["/report-definitions"]
    .parse(await json(`/report-definitions${query}`, who))
    .items.map((row) => row.id);
const runs = async (who?: Who, query = "") =>
  ROUTES["/report-runs"].parse(await json(`/report-runs${query}`, who)).items.map((row) => row.id);
const boards = async (who?: Who) =>
  ROUTES["/report-dashboards"].parse(await json("/report-dashboards", who)).items;
const schedules = async (who?: Who, query = "") =>
  ROUTES["/report-schedules"]
    .parse(await json(`/report-schedules${query}`, who))
    .items.map((row) => row.id);
const drafts = async (who?: Who, query = "") =>
  ROUTES["/report-drafts"].parse(await json(`/report-drafts${query}`, who)).items.map((r) => r.id);

function grant(tenantId: string, key: "teacher" | "admin", ...codes: string[]) {
  mockDb.roles = mockDb.roles.map((role) =>
    role.id === roleId(tenantId, key)
      ? { ...role, permissions: [...role.permissions, ...codes] }
      : role,
  );
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M74 read handlers", () => {
  it("lists an owner's reports, runs, dashboard and schedules, and narrows with filters", async () => {
    expect((await datasets(ROBERT)).map((row) => row.code)).toEqual(
      expect.arrayContaining(["attendance_daily", "fee_collections", "enrolment_summary"]),
    );
    expect(await reports(ROBERT)).toEqual([BI_REPORT.nbAttendance, BI_REPORT.nbFees]);
    expect(await reports(ROBERT, "?datasetCode=fee_collections")).toEqual([BI_REPORT.nbFees]);
    expect(await runs(ROBERT)).toEqual([BI_RUN.nbScreen]);
    expect(await runs(ROBERT, `?reportId=${BI_REPORT.nbFees}`)).toEqual([]);
    expect(await runs(ROBERT, "?status=failed")).toEqual([]);
    const [board] = await boards(ROBERT);
    expect(board).toMatchObject({ id: BI_DASHBOARD.nb });
    expect(board!.tiles).toHaveLength(2);
    expect(await schedules(ROBERT, `?reportId=${BI_REPORT.nbFees}`)).toEqual([
      BI_SCHEDULE.nbMonthly,
    ]);
    expect(await drafts(HELEN)).toHaveLength(3);
    expect(await drafts(HELEN, "?decision=pending")).toEqual([BI_NL_DRAFT.pending]);
  });

  it("lists a restricted field only to people with its second right", async () => {
    expect(JSON.stringify(await datasets(ROBERT))).toMatch(/feesOutstandingMinor.*restricted/);
    mockDb.roles = mockDb.roles.map((role) => ({
      ...role,
      permissions: role.permissions.filter((code) => code !== "m18.fees.manage"),
    }));
    for (const path of PATHS) {
      expect(JSON.stringify(await json(path, ROBERT)), path).not.toMatch(/Outstanding|restricted/);
    }
    const fees = mockDb.reportDefinitions.find((row) => row.id === BI_REPORT.nbFees)!;
    fees.filters = [{ field: "feesOutstandingMinor", op: "gte", value: 1 }];
    expect(await reports(ROBERT)).toEqual([BI_REPORT.nbAttendance]);
    expect(await schedules(ROBERT)).toEqual([]);
  });

  it("shows an admin only what is shared with them, not another person's private report", async () => {
    expect(await reports(HELEN)).toEqual([BI_REPORT.rvFees]);
    expect((await get(`/report-runs?reportId=${BI_REPORT.rvAttendance}`)).status).toBe(404);
    expect(await runs(HELEN)).toEqual([]);
    expect(await boards(HELEN)).toEqual([]);
    expect(await schedules(HELEN)).toEqual([BI_SCHEDULE.rvWeekly]);

    mockDb.roleAssignments = mockDb.roleAssignments.map((row) =>
      row.userId === USER.rvHelen && row.roleId === roleId(rv, "admin")
        ? { ...row, effectiveTo: "2026-02-01" }
        : row,
    );
    expect(await reports(HELEN)).toEqual([]);
  });

  it("follows the viewer's own rights in the source module, even for the owner", async () => {
    expect((await datasets(TOM)).map((row) => row.code)).not.toContain("fee_collections");
    expect(await reports(TOM)).toEqual([BI_REPORT.rvAttendance]);
    expect(await runs(TOM)).toEqual([BI_RUN.rvScreen]);
    expect((await boards(TOM))[0]!.tiles.map((tile) => tile.reportId)).toEqual([
      BI_REPORT.rvAttendance,
    ]);
    expect((await get("/report-definitions?datasetCode=fee_collections", TOM)).status).toBe(404);
    expect((await get("/report-schedules", TOM)).status).toBe(403);
    expect((await get("/report-drafts", TOM)).status).toBe(403);

    grant(rv, "teacher", "m18.fees.read");
    expect(await reports(TOM)).toEqual([BI_REPORT.rvAttendance, BI_REPORT.rvFees]);
    expect(await runs(TOM)).toEqual([BI_RUN.rvScreen, BI_RUN.rvRunning]);
    grant(rv, "teacher", "m74.reports.export");
    expect(await runs(TOM)).toHaveLength(5);

    mockDb.entitlements = mockDb.entitlements.map((row) =>
      row.tenantId === rv && row.moduleId === "M18" ? { ...row, enabled: false } : row,
    );
    expect(await reports(TOM)).toEqual([BI_REPORT.rvAttendance]);
  });

  it("answers 404 for a foreign report and 400 for an unknown value", async () => {
    for (const path of ["/report-runs", "/report-schedules"]) {
      expect((await get(`${path}?reportId=${BI_REPORT.nbFees}`)).status, path).toBe(404);
    }
    expect((await get("/report-runs?status=lost")).status).toBe(400);
    expect((await get("/report-drafts?decision=maybe")).status).toBe(400);
  });

  it("denies guardians, learners and tenants without the module", async () => {
    for (const path of PATHS) {
      for (const userId of [USER.rvGrace, USER.rvOliver]) {
        expect((await get(path, [userId, rv])).status, path).toBe(403);
      }
    }
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M74"),
    );
    for (const path of PATHS) {
      const response = await get(path);
      expect(response.status, path).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
