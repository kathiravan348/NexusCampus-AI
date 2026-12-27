import {
  CoverAssignmentSchema,
  CoverFairnessRuleSchema,
  CoverLoadSchema,
  CoverProposalSchema,
  CoverRequestSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { COVER_IDS, TENANT, USER } from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;

const ALL_ROUTES = [
  "/cover-requests",
  `/cover-requests/${COVER_IDS[nb].reqCovered}`,
  "/cover-assignments",
  "/cover-proposals",
  "/cover-fairness-rules",
  "/cover-loads",
] as const;

const RequestPage = pageSchema(CoverRequestSchema);
const AssignmentPage = pageSchema(CoverAssignmentSchema);
const ProposalPage = pageSchema(CoverProposalSchema);
const FairnessRulePage = pageSchema(CoverFairnessRuleSchema);
const LoadPage = pageSchema(CoverLoadSchema);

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

describe("M51 read handlers", () => {
  it("serves all M51 endpoints and filters to admin with contract-valid rows", async () => {
    const ofNb = <T extends { tenantId: string }>(rows: readonly T[]) =>
      rows.filter((r) => r.tenantId === nb);

    const cases: readonly [string, Parser<{ items: unknown[] }>, readonly unknown[]][] = [
      ["/cover-requests", RequestPage, ofNb(mockDb.coverRequests)],
      [
        "/cover-requests?date=2026-10-19",
        RequestPage,
        ofNb(mockDb.coverRequests).filter((r) => r.date === "2026-10-19"),
      ],
      ["/cover-assignments", AssignmentPage, ofNb(mockDb.coverAssignments)],
      [
        `/cover-assignments?coverRequestId=${COVER_IDS[nb].reqCovered}`,
        AssignmentPage,
        ofNb(mockDb.coverAssignments).filter((r) => r.coverRequestId === COVER_IDS[nb].reqCovered),
      ],
      ["/cover-proposals", ProposalPage, ofNb(mockDb.coverProposals)],
      [
        `/cover-proposals?coverRequestId=${COVER_IDS[nb].reqOpen}`,
        ProposalPage,
        ofNb(mockDb.coverProposals).filter((r) => r.coverRequestId === COVER_IDS[nb].reqOpen),
      ],
      ["/cover-fairness-rules", FairnessRulePage, ofNb(mockDb.coverFairnessRules)],
      ["/cover-loads", LoadPage, ofNb(mockDb.coverLoads)],
      [
        "/cover-loads?weekStart=2026-10-12",
        LoadPage,
        ofNb(mockDb.coverLoads).filter((r) => r.weekStart === "2026-10-12"),
      ],
    ];

    const byId = (rows: readonly { readonly id?: string }[]) =>
      [...rows].sort((a, b) => (a.id ?? "").localeCompare(b.id ?? ""));
    for (const [route, schema, expected] of cases) {
      const { items } = await parse(await get(route), schema);
      expect(byId(items as { id?: string }[])).toEqual(byId(expected as { id?: string }[]));
    }

    const requests = (await parse(await get("/cover-requests"), RequestPage)).items;
    const dates = requests.map((row) => row.date);
    expect(dates).toEqual([...dates].sort().reverse());
    const ofDay = new Set(requests.filter((row) => row.date === dates[0]).map((row) => row.id));
    const assigned = await parse(await get(`/cover-assignments?date=${dates[0]}`), AssignmentPage);
    expect(assigned.items).toEqual(
      ofNb(mockDb.coverAssignments).filter((row) => ofDay.has(row.coverRequestId)),
    );

    const detail = await parse(
      await get(`/cover-requests/${COVER_IDS[nb].reqCovered}`),
      CoverRequestSchema,
    );
    expect(detail.id).toBe(COVER_IDS[nb].reqCovered);

    const proposals = await parse(await get("/cover-proposals"), ProposalPage);
    expect(proposals.items.every((p) => p.aiGenerated)).toBe(true);

    // Narrowing weekStart with a second week present on Northbridge.
    const baseLoad = ofNb(mockDb.coverLoads)[0];
    if (!baseLoad) throw new Error("Missing Northbridge cover load fixture");
    mockDb.coverLoads.push({ ...baseLoad, weekStart: "2026-10-19", covers: 2, minutes: 100 });
    expect((await parse(await get("/cover-loads"), LoadPage)).total).toBe(2);
    const byWeek = await parse(await get("/cover-loads?weekStart=2026-10-12"), LoadPage);
    expect(byWeek.items).toEqual([baseLoad]);
    const emptyWeek = await parse(await get("/cover-loads?weekStart=2026-10-26"), LoadPage);
    expect(emptyWeek.items).toEqual([]);
  });

  it("serves Riverside fixtures and filters when M51 is entitled", async () => {
    if (!mockDb.entitlements.some((e) => e.tenantId === rv && e.moduleId === "M51" && e.enabled)) {
      mockDb.entitlements.push({
        tenantId: rv,
        moduleId: "M51",
        enabled: true,
        source: "plan",
        expiresAt: null,
      });
    }
    const rvGet = (path: string) => get(path, USER.rvHelen, rv);
    expect((await parse(await rvGet("/cover-requests"), RequestPage)).total).toBe(2);
    const rvByDate = await parse(await rvGet("/cover-requests?date=2026-10-14"), RequestPage);
    expect(rvByDate.items).toHaveLength(1);
    const rvDetail = await parse(
      await rvGet(`/cover-requests/${COVER_IDS[rv].reqCovered}`),
      CoverRequestSchema,
    );
    expect(rvDetail.id).toBe(COVER_IDS[rv].reqCovered);
    const rvAssignments = await parse(
      await rvGet(`/cover-assignments?coverRequestId=${COVER_IDS[rv].reqCovered}`),
      AssignmentPage,
    );
    expect(rvAssignments.items).toHaveLength(2);
    const rvProposals = await parse(
      await rvGet(`/cover-proposals?coverRequestId=${COVER_IDS[rv].reqPartlyCovered}`),
      ProposalPage,
    );
    expect(rvProposals.items).toHaveLength(1);
    expect((await parse(await rvGet("/cover-fairness-rules"), FairnessRulePage)).total).toBe(1);
    expect((await parse(await rvGet("/cover-loads"), LoadPage)).total).toBe(2);
    const rvLoads = await parse(await rvGet("/cover-loads?weekStart=2026-10-12"), LoadPage);
    expect(rvLoads.items).toHaveLength(1);
  });

  it("returns 404 without leaking names for cross-tenant ids and filters", async () => {
    const crossTenantRoutes = [
      `/cover-requests/${COVER_IDS[rv].reqCovered}`,
      `/cover-assignments?coverRequestId=${COVER_IDS[rv].reqCovered}`,
      `/cover-proposals?coverRequestId=${COVER_IDS[rv].reqPartlyCovered}`,
      "/cover-requests/cover-req-missing",
    ];
    for (const route of crossTenantRoutes) {
      const res = await get(route);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      expect(JSON.stringify(body)).not.toMatch(/Tom|Amira|Helen|Riverside/i);
    }
  });

  it("lets teachers read requests and assignments; denies manage routes", async () => {
    const teacherGet = (path: string) => get(path, USER.nbElena);
    expect((await parse(await teacherGet("/cover-requests"), RequestPage)).total).toBe(3);
    const byDate = await parse(await teacherGet("/cover-requests?date=2026-10-19"), RequestPage);
    expect(byDate.items).toHaveLength(1);
    const detail = await parse(
      await teacherGet(`/cover-requests/${COVER_IDS[nb].reqCovered}`),
      CoverRequestSchema,
    );
    expect(detail.id).toBe(COVER_IDS[nb].reqCovered);
    expect((await parse(await teacherGet("/cover-assignments"), AssignmentPage)).total).toBe(2);
    const byReq = await parse(
      await teacherGet(`/cover-assignments?coverRequestId=${COVER_IDS[nb].reqCovered}`),
      AssignmentPage,
    );
    expect(byReq.items).toHaveLength(1);

    const managerOnly = [
      "/cover-proposals",
      `/cover-proposals?coverRequestId=${COVER_IDS[nb].reqOpen}`,
      "/cover-fairness-rules",
      "/cover-loads",
      "/cover-loads?weekStart=2026-10-12",
    ];
    for (const route of managerOnly) {
      const res = await get(route, USER.nbElena);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }
  });

  it("denies guardian and learner on every endpoint", async () => {
    for (const userId of [USER.nbPatricia, USER.nbJordan]) {
      for (const route of ALL_ROUTES) {
        const res = await get(route, userId);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }
  });

  it("enforces M51 entitlement for non-entitled tenants and when removed", async () => {
    const nonEntitled: readonly [string, string][] = [
      [ls, USER.lsPriya],
      [ax, USER.axKarthik],
      [hm, USER.hmWeiLing],
    ];
    for (const [tenantId, userId] of nonEntitled) {
      for (const route of ALL_ROUTES) {
        const res = await get(route, userId, tenantId);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
      }
    }

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === nb && row.moduleId === "M51"),
    );
    for (const route of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
