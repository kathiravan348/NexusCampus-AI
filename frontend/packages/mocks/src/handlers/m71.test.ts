import {
  ResearchBudgetLineSchema,
  ResearchEthicsApprovalSchema,
  ResearchGrantSchema,
  ResearchProjectSchema,
  ResearchPublicationSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  RESEARCH_BUDGET_LINE as LINE,
  RESEARCH_ETHICS_APPROVAL as ETHICS,
  RESEARCH_FILE as FILE,
  RESEARCH_GRANT as GRANT,
  RESEARCH_PROJECT as PROJECT,
  RESEARCH_PUBLICATION as PUB,
  TENANT,
  USER,
  roleId,
} from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;

const ProjectPage = pageSchema(ResearchProjectSchema);
const GrantPage = pageSchema(ResearchGrantSchema);
const BudgetLinePage = pageSchema(ResearchBudgetLineSchema);
const PublicationPage = pageSchema(ResearchPublicationSchema);
const EthicsPage = pageSchema(ResearchEthicsApprovalSchema);

const ALL_ROUTES = [
  "/research-projects",
  `/research-projects/${PROJECT.nbActive}`,
  "/research-grants",
  "/research-budget-lines",
  "/research-publications",
  "/research-ethics-approvals",
] as const;

function get(path: string, userId: string = USER.nbRobert, tenantId: string = nb) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

async function expectNotFoundWithoutLeak(response: Response, leakPattern: RegExp): Promise<void> {
  expect(response.status).toBe(404);
  const body = await response.json();
  expect(body).toMatchObject({ error: { code: "not_found" } });
  expect(JSON.stringify(body)).not.toMatch(leakPattern);
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M71 read handlers", () => {
  it("lists M71 endpoints in entitled tenants and blocks non-entitled ones", async () => {
    expect((await parse(await get("/research-projects"), ProjectPage)).total).toBe(3);
    expect((await parse(await get("/research-grants"), GrantPage)).total).toBe(3);
    expect((await parse(await get("/research-budget-lines"), BudgetLinePage)).total).toBe(5);
    expect((await parse(await get("/research-publications"), PublicationPage)).total).toBe(6);
    expect((await parse(await get("/research-ethics-approvals"), EthicsPage)).total).toBe(4);

    const nonEntitled: readonly [tenantId: string, userId: string][] = [
      [ls, USER.lsPriya],
      [rv, USER.rvHelen],
      [ax, USER.axKarthik],
      [hm, USER.hmWeiLing],
    ];
    for (const [tenantId, userId] of nonEntitled) {
      const res = await get("/research-projects", userId, tenantId);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });

  it("serves project detail and narrows every filtered list", async () => {
    const detail = await parse(
      await get(`/research-projects/${PROJECT.nbActive}`),
      ResearchProjectSchema,
    );
    expect(detail.id).toBe(PROJECT.nbActive);

    const grants = await parse(
      await get(`/research-grants?projectId=${PROJECT.nbActive}`),
      GrantPage,
    );
    expect(grants.items.map((item) => item.id)).toEqual([GRANT.nbAwarded]);

    const lines = await parse(
      await get(`/research-budget-lines?grantId=${GRANT.nbAwarded}`),
      BudgetLinePage,
    );
    expect(lines.items.map((item) => item.id)).toEqual([
      LINE.nbStaff,
      LINE.nbEquipment,
      LINE.nbOverhead,
    ]);

    const publications = await parse(
      await get(`/research-publications?projectId=${PROJECT.nbCompleted}`),
      PublicationPage,
    );
    expect(publications.items.map((item) => item.id)).toEqual([PUB.nbBook, PUB.nbChapter]);

    const ethics = await parse(
      await get(`/research-ethics-approvals?projectId=${PROJECT.nbProposed}`),
      EthicsPage,
    );
    expect(ethics.items.map((item) => item.id)).toEqual([ETHICS.nbConditional, ETHICS.nbDraft]);
  });

  it("returns 404 without leaking data for cross-tenant or unknown ids", async () => {
    const leak = new RegExp(
      [
        "Worked-Example",
        "National Education Research Board",
        "Faculty research release",
        "Apex Academic Ethics",
        "100000000",
        "85000000",
        "50000000",
        FILE.axGrantAwarded,
        FILE.axReportPdf,
        FILE.axEthicsRejected,
      ].join("|"),
      "i",
    );
    const routes = [
      `/research-projects/${PROJECT.axActive}`,
      "/research-projects/rpr-does-not-exist",
      `/research-grants?projectId=${PROJECT.axActive}`,
      "/research-grants?projectId=rpr-does-not-exist",
      `/research-budget-lines?grantId=${GRANT.axAwarded}`,
      "/research-budget-lines?grantId=rgr-does-not-exist",
      `/research-publications?projectId=${PROJECT.axActive}`,
      "/research-publications?projectId=rpr-does-not-exist",
      `/research-ethics-approvals?projectId=${PROJECT.axActive}`,
      "/research-ethics-approvals?projectId=rpr-does-not-exist",
    ];
    for (const route of routes) {
      await expectNotFoundWithoutLeak(await get(route), leak);
    }
  });

  it("scopes read-only staff and denies budget lines and ethics", async () => {
    const activeProject = mockDb.researchProjects.find((row) => row.id === PROJECT.nbActive);
    const awardedGrant = mockDb.researchGrants.find((row) => row.id === GRANT.nbAwarded);
    expect(activeProject).toBeDefined();
    expect(awardedGrant).toBeDefined();
    if (activeProject) {
      mockDb.researchProjects.push({
        ...activeProject,
        id: "rpr-nb-withdrawn-test",
        code: "NB-RES-2026-99",
        title: "Withdrawn Secret Cluster Study",
        status: "withdrawn",
        endOn: null,
      });
    }
    if (awardedGrant) {
      mockDb.researchGrants.push({
        ...awardedGrant,
        id: "rgr-nb-drafting-test",
        sponsorName: "Drafting Secret Sponsor",
        sponsorReference: null,
        providerKey: null,
        status: "drafting",
        requestedAmount: 7770000,
        awardedAmount: null,
        submittedAt: null,
        awardedOn: null,
        startsOn: null,
        endsOn: null,
        agreementFileId: null,
      });
    }

    expect((await parse(await get("/research-projects"), ProjectPage)).total).toBe(4);
    expect((await parse(await get("/research-grants"), GrantPage)).total).toBe(4);

    const projects = await parse(await get("/research-projects", USER.nbElena), ProjectPage);
    expect(projects.items.map((item) => item.id)).toEqual([PROJECT.nbActive, PROJECT.nbCompleted]);

    const leak = /Privacy-Preserving|Withdrawn Secret|Drafting Secret|7770000|9500000/i;
    for (const hiddenRoute of [
      `/research-projects/${PROJECT.nbProposed}`,
      "/research-projects/rpr-nb-withdrawn-test",
      `/research-grants?projectId=${PROJECT.nbProposed}`,
      "/research-grants?projectId=rpr-nb-withdrawn-test",
      `/research-publications?projectId=${PROJECT.nbProposed}`,
      "/research-publications?projectId=rpr-nb-withdrawn-test",
    ]) {
      await expectNotFoundWithoutLeak(await get(hiddenRoute, USER.nbElena), leak);
    }

    const grants = await parse(await get("/research-grants", USER.nbElena), GrantPage);
    expect(grants.items.map((item) => item.id)).toEqual([GRANT.nbAwarded, GRANT.nbClosed]);

    const publications = await parse(
      await get("/research-publications", USER.nbElena),
      PublicationPage,
    );
    expect(publications.items.map((item) => item.id)).toEqual([
      PUB.nbJournal,
      PUB.nbConference,
      PUB.nbBook,
      PUB.nbDataset,
    ]);

    for (const restricted of ["/research-budget-lines", "/research-ethics-approvals"]) {
      const res = await get(restricted, USER.nbElena);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }
  });

  it("allows ethics role to read approvals while denying budget lines", async () => {
    const teacherRole = mockDb.roles.find((role) => role.id === roleId(nb, "teacher"));
    expect(teacherRole).toBeDefined();
    if (teacherRole) teacherRole.permissions = [...teacherRole.permissions, "m71.ethics.decide"];

    const ethics = await parse(
      await get(`/research-ethics-approvals?projectId=${PROJECT.nbProposed}`, USER.nbElena),
      EthicsPage,
    );
    expect(ethics.items.map((item) => item.id)).toEqual([ETHICS.nbConditional, ETHICS.nbDraft]);

    const budget = await get("/research-budget-lines", USER.nbElena);
    expect(budget.status).toBe(403);
    expect(await budget.json()).toMatchObject({ error: { code: "forbidden" } });
  });

  it("denies guardians and learners on every M71 endpoint", async () => {
    for (const userId of [USER.nbPatricia, USER.nbJordan]) {
      for (const route of ALL_ROUTES) {
        const res = await get(route, userId);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }
  });

  it("enforces M71 entitlement on every endpoint", async () => {
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === nb && row.moduleId === "M71"),
    );
    for (const route of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
