import {
  EquipmentCalibrationSchema,
  LabRiskCheckSchema,
  LabSafetyLogEntrySchema,
  PracticalCompetencySchema,
  PracticalLogEntrySchema,
  PracticalProgressSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  ASSET,
  EQUIPMENT_CALIBRATION as EC,
  LAB_RISK_CHECK as RC,
  LEARNER,
  PRACTICAL_COMPETENCY as PC,
  ROOM,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;

const SafetyLogPage = pageSchema(LabSafetyLogEntrySchema);
const RiskCheckPage = pageSchema(LabRiskCheckSchema);
const CalibrationPage = pageSchema(EquipmentCalibrationSchema);
const CompetencyPage = pageSchema(PracticalCompetencySchema);
const PracticalLogPage = pageSchema(PracticalLogEntrySchema);
const PracticalProgressPage = pageSchema(PracticalProgressSchema);

const READ_ROUTES = [
  "/lab-safety-log-entries",
  "/lab-risk-checks",
  "/equipment-calibrations",
  "/practical-competencies",
] as const;

const SIGNOFF_ROUTES = ["/practical-log-entries", "/practical-progress"] as const;

const ALL_ROUTES = [...READ_ROUTES, ...SIGNOFF_ROUTES] as const;

function get(path: string, userId: string = USER.nbRobert, tenantId: string = nb) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M89 read handlers", () => {
  it("lists every M89 endpoint in entitled tenants and rejects unentitled ones", async () => {
    const lists: readonly [string, Parser<{ total: number }>, number][] = [
      ["/lab-safety-log-entries", SafetyLogPage, 5],
      ["/lab-risk-checks", RiskCheckPage, 1],
      ["/equipment-calibrations", CalibrationPage, 2],
      ["/practical-competencies", CompetencyPage, 2],
      ["/practical-log-entries", PracticalLogPage, 5],
      ["/practical-progress", PracticalProgressPage, 2],
    ];
    for (const [route, schema, expected] of lists) {
      expect((await parse(await get(route), schema)).total).toBe(expected);
    }

    const unentitled: readonly [string, string][] = [
      [ls, USER.lsPriya],
      [rv, USER.rvHelen],
      [ax, USER.axKarthik],
      [hm, USER.hmWeiLing],
    ];
    for (const [tenantId, userId] of unentitled) {
      const res = await get("/lab-safety-log-entries", userId, tenantId);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });

  it("narrows list filters by roomId, assetId and learnerId", async () => {
    const labChecks = await parse(
      await get(`/lab-risk-checks?roomId=${ROOM.nb[1]}`),
      RiskCheckPage,
    );
    expect(labChecks.items.map((item) => item.id)).toEqual([RC.nbBlocked]);

    const lectureChecks = await parse(
      await get(`/lab-risk-checks?roomId=${ROOM.nb[0]}`),
      RiskCheckPage,
    );
    expect(lectureChecks.items).toHaveLength(0);

    const centrifugeCals = await parse(
      await get(`/equipment-calibrations?assetId=${ASSET.nbCentrifuge}`),
      CalibrationPage,
    );
    expect(centrifugeCals.items.map((item) => item.id)).toEqual([EC.nbCentrifuge]);

    const vanCals = await parse(
      await get(`/equipment-calibrations?assetId=${ASSET.nbVan}`),
      CalibrationPage,
    );
    expect(vanCals.items.map((item) => item.id)).toEqual([EC.nbVan]);

    const jordanLogs = await parse(
      await get(`/practical-log-entries?learnerId=${LEARNER.nbJordan}`),
      PracticalLogPage,
    );
    expect(jordanLogs.items).toHaveLength(2);
    expect(jordanLogs.items.every((item) => item.learnerId === LEARNER.nbJordan)).toBe(true);

    const sofiaLogs = await parse(
      await get(`/practical-log-entries?learnerId=${LEARNER.nbSofia}`),
      PracticalLogPage,
    );
    expect(sofiaLogs.items).toHaveLength(3);
    expect(sofiaLogs.items.every((item) => item.learnerId === LEARNER.nbSofia)).toBe(true);

    const jordanProgress = await parse(
      await get(`/practical-progress?learnerId=${LEARNER.nbJordan}`),
      PracticalProgressPage,
    );
    expect(jordanProgress.items.map((item) => item.competencyId)).toEqual([PC.nbClinical]);

    const sofiaProgress = await parse(
      await get(`/practical-progress?learnerId=${LEARNER.nbSofia}`),
      PracticalProgressPage,
    );
    expect(sofiaProgress.items.map((item) => item.competencyId)).toEqual([PC.nbFlight]);
  });

  it("returns 404 without leaking names for cross-tenant or unknown filter ids", async () => {
    const missingRoutes = [
      `/lab-risk-checks?roomId=${ROOM.rvNorth[1]}`,
      "/lab-risk-checks?roomId=rom-does-not-exist",
      `/equipment-calibrations?assetId=${ASSET.rvProjector}`,
      "/equipment-calibrations?assetId=ast-does-not-exist",
      `/practical-log-entries?learnerId=${LEARNER.rvOliver}`,
      "/practical-log-entries?learnerId=lrn-does-not-exist",
      `/practical-progress?learnerId=${LEARNER.rvOliver}`,
      "/practical-progress?learnerId=lrn-does-not-exist",
    ];
    for (const route of missingRoutes) {
      const res = await get(route);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      expect(JSON.stringify(body)).not.toMatch(/Riverside|Oliver|Amira|Titration|Projector/i);
    }
  });

  it("allows teachers on all M89 routes and separates read from signoff grants", async () => {
    const teacherLists: readonly [string, Parser<{ total: number }>, number][] = [
      ["/lab-safety-log-entries", SafetyLogPage, 5],
      ["/lab-risk-checks", RiskCheckPage, 1],
      ["/equipment-calibrations", CalibrationPage, 2],
      ["/practical-competencies", CompetencyPage, 2],
      ["/practical-log-entries", PracticalLogPage, 5],
      ["/practical-progress", PracticalProgressPage, 2],
    ];
    for (const [route, schema, expected] of teacherLists) {
      expect((await parse(await get(route, USER.nbElena), schema)).total).toBe(expected);
    }

    for (const role of mockDb.roles.filter((r) => r.tenantId === nb)) {
      role.permissions = role.permissions.filter((p) => p !== "m89.signoff.record");
    }
    for (const route of SIGNOFF_ROUTES) {
      expect((await get(route, USER.nbRobert)).status).toBe(200);
      expect((await get(route, USER.nbElena)).status).toBe(403);
    }
    for (const route of READ_ROUTES) {
      expect((await get(route, USER.nbElena)).status).toBe(200);
    }
  });

  it("denies learners and guardians on every endpoint and enforces M89 entitlement", async () => {
    for (const userId of [USER.nbJordan, USER.nbPatricia]) {
      for (const route of ALL_ROUTES) {
        const res = await get(route, userId);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === nb && row.moduleId === "M89"),
    );
    for (const route of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
