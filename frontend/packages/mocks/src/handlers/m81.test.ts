import {
  EsgCarbonReportSchema,
  EsgEmissionFactorSchema,
  EsgReportDraftSuggestionSchema,
  EsgResourceRecordSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  ESG_FX_DRAFT,
  ESG_FX_FACTOR,
  ESG_FX_RECORD,
  ESG_FX_REPORT,
  TENANT,
  USER,
  esgFxFactorId,
} from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const nb = [USER.nbRobert, TENANT.northbridge] as const;
const ROUTES = {
  "/esg-resource-records": pageSchema(EsgResourceRecordSchema),
  "/esg-emission-factors": pageSchema(EsgEmissionFactorSchema),
  "/esg-carbon-reports": pageSchema(EsgCarbonReportSchema),
  "/esg-report-drafts": pageSchema(EsgReportDraftSuggestionSchema),
} as const;
type Path = keyof typeof ROUTES;
const PATHS = Object.keys(ROUTES) as Path[];

const get = (path: string, userId: string = USER.rvHelen, tenantId: string = rv) =>
  fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
async function ids(path: Path, query = "", userId?: string, tenantId?: string) {
  const response = await get(`${path}${query}`, userId, tenantId);
  expect(response.status, `${path}${query}`).toBe(200);
  return ROUTES[path].parse(await response.json()).items.map((row) => row.id);
}
const recordsOf = (prefix: string) =>
  Object.entries(ESG_FX_RECORD)
    .filter(([key]) => key.startsWith(prefix))
    .map(([, id]) => id)
    .sort();
const onlyRight = (code: string) => {
  resetMockDb();
  mockDb.roles = mockDb.roles.map((role) => ({
    ...role,
    permissions: [...role.permissions.filter((c) => !c.startsWith("m81.")), code],
  }));
};

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M81 read handlers", () => {
  it("lists each tenant's own rows only, newest report first", async () => {
    expect((await ids("/esg-resource-records")).sort()).toEqual(recordsOf("rv"));
    expect(await ids("/esg-carbon-reports")).toEqual([
      ESG_FX_REPORT.rvOctober,
      ESG_FX_REPORT.rvSeptember,
    ]);
    expect(await ids("/esg-report-drafts")).toEqual([
      ESG_FX_DRAFT.rvOctober,
      ESG_FX_DRAFT.rvSeptember,
    ]);
    expect((await ids("/esg-resource-records", "", ...nb)).sort()).toEqual(recordsOf("nb"));
    expect(await ids("/esg-carbon-reports", "", ...nb)).toEqual([
      ESG_FX_REPORT.nbOctober,
      ESG_FX_REPORT.nbSeptember,
    ]);
    expect(await ids("/esg-report-drafts", "", ...nb)).toEqual([ESG_FX_DRAFT.nbOctober]);
  });

  it("shares the platform's factors but never another tenant's own", async () => {
    const shared = mockDb.esgFactors.filter((row) => row.tenantId === null).map((row) => row.id);
    expect((await ids("/esg-emission-factors")).sort()).toEqual(
      [...shared, ESG_FX_FACTOR.rvElectricity].sort(),
    );
    expect((await ids("/esg-emission-factors", "", ...nb)).sort()).toEqual([...shared].sort());
  });

  it("narrows with filters", async () => {
    expect((await ids("/esg-resource-records", "?category=travel")).sort()).toEqual(
      [ESG_FX_RECORD.rvBus, ESG_FX_RECORD.rvCar, ESG_FX_RECORD.rvWalkCycle].sort(),
    );
    expect(await ids("/esg-emission-factors", "?activity=gas")).toEqual([esgFxFactorId("gas")]);
    expect(await ids("/esg-carbon-reports", "?status=draft")).toEqual([ESG_FX_REPORT.rvOctober]);
    expect(await ids("/esg-report-drafts", "?decision=pending")).toEqual([ESG_FX_DRAFT.rvOctober]);
    expect(await ids("/esg-report-drafts", `?reportId=${ESG_FX_REPORT.rvSeptember}`)).toEqual([
      ESG_FX_DRAFT.rvSeptember,
    ]);
  });

  it("answers 404 for another tenant's report and 400 for an unknown value", async () => {
    const foreign = `/esg-report-drafts?reportId=${ESG_FX_REPORT.nbOctober}`;
    expect((await get(foreign)).status).toBe(404);
    for (const path of [
      "/esg-resource-records?category=noise",
      "/esg-emission-factors?activity=noise",
      "/esg-carbon-reports?status=gone",
      "/esg-report-drafts?decision=maybe",
    ]) {
      expect((await get(path)).status, path).toBe(400);
    }
  });

  it("shows a reader approved reports only", async () => {
    onlyRight("m81.sustainability.read");
    expect(await ids("/esg-carbon-reports")).toEqual([ESG_FX_REPORT.rvSeptember]);
    expect(await ids("/esg-carbon-reports", "?status=draft")).toEqual([]);
    expect(await ids("/esg-carbon-reports", "", ...nb)).toEqual([ESG_FX_REPORT.nbOctober]);
  });

  it("opens each list only with its own right", async () => {
    const opened = async (code: string) => {
      onlyRight(code);
      const statuses = await Promise.all(PATHS.map(async (path) => (await get(path)).status));
      expect(statuses.every((status) => status === 200 || status === 403)).toBe(true);
      return PATHS.filter((_, index) => statuses[index] === 200);
    };
    expect(await opened("m81.sustainability.read")).toEqual(PATHS.slice(0, 3));
    expect(await opened("m81.sustainability.manage")).toEqual(PATHS);
    expect(await opened("m81.reports.approve")).toEqual(PATHS);
  });

  it("denies other roles and tenants without the module", async () => {
    for (const path of PATHS) {
      for (const userId of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
        expect((await get(path, userId)).status, `${userId} ${path}`).toBe(403);
      }
      const response = await get(path, USER.lsPriya, TENANT.littleSteps);
      expect(response.status, path).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
