import {
  AccreditationCriterionSchema,
  AccreditationEvidenceLinkSchema,
  AccreditationFrameworkSchema,
  AccreditationSelfStudyReportSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  ACCREDITATION_CRITERION as CRIT,
  ACCREDITATION_EVIDENCE_LINK as EV,
  ACCREDITATION_FILE as FILE,
  ACCREDITATION_FRAMEWORK as FW,
  ACCREDITATION_SELF_STUDY_REPORT as SSR,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;

const FrameworkPage = pageSchema(AccreditationFrameworkSchema);
const CriterionPage = pageSchema(AccreditationCriterionSchema);
const EvidencePage = pageSchema(AccreditationEvidenceLinkSchema);
const SelfStudyPage = pageSchema(AccreditationSelfStudyReportSchema);

const ALL_ROUTES = [
  "/accreditation-frameworks",
  "/accreditation-criteria",
  "/accreditation-evidence-links",
  "/accreditation-self-study-reports",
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

describe("M72 read handlers", () => {
  it("lists M72 endpoints in entitled tenants and blocks non-entitled ones", async () => {
    const frameworks = await parse(await get("/accreditation-frameworks"), FrameworkPage);
    expect(frameworks.items.map((item) => item.id)).toEqual([FW.globalHeActive, FW.nbDraft]);

    expect((await parse(await get("/accreditation-criteria"), CriterionPage)).total).toBe(6);
    expect((await parse(await get("/accreditation-evidence-links"), EvidencePage)).total).toBe(4);
    expect((await parse(await get("/accreditation-self-study-reports"), SelfStudyPage)).total).toBe(
      2,
    );

    const nonEntitled: readonly [tenantId: string, userId: string][] = [
      [ls, USER.lsPriya],
      [rv, USER.rvHelen],
      [ax, USER.axKarthik],
      [hm, USER.hmWeiLing],
    ];
    for (const [tenantId, userId] of nonEntitled) {
      const res = await get("/accreditation-frameworks", userId, tenantId);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });

  it("narrows criteria, evidence links and self-study reports by filter id", async () => {
    const globalCriteria = await parse(
      await get(`/accreditation-criteria?frameworkId=${FW.globalHeActive}`),
      CriterionPage,
    );
    expect(globalCriteria.items.map((item) => item.id)).toEqual([
      CRIT.heCurr,
      CRIT.heCurrMap,
      CRIT.heRes,
      CRIT.heResOutputs,
      CRIT.heStaff,
    ]);

    const draftCriteria = await parse(
      await get(`/accreditation-criteria?frameworkId=${FW.nbDraft}`),
      CriterionPage,
    );
    expect(draftCriteria.items.map((item) => item.id)).toEqual([CRIT.nbDraftLabs]);

    const evidence = await parse(
      await get(`/accreditation-evidence-links?criterionId=${CRIT.heResOutputs}`),
      EvidencePage,
    );
    expect(evidence.items.map((item) => item.id)).toEqual([EV.nbResearchProject, EV.nbPublication]);

    const reports = await parse(
      await get(`/accreditation-self-study-reports?frameworkId=${FW.globalHeActive}`),
      SelfStudyPage,
    );
    expect(reports.items.map((item) => item.id)).toEqual([SSR.nbSubmitted]);
  });

  it("returns 404 without leaking data for cross-tenant or unknown ids", async () => {
    const leak = new RegExp(
      [
        "School Inspection",
        "Coaching Quality",
        "Education Standards Inspectorate",
        "Quality of Education",
        "Syllabus Design",
        "Inspection 2026-27",
        FILE.rvGovernancePack,
      ].join("|"),
      "i",
    );
    const routes = [
      `/accreditation-criteria?frameworkId=${FW.rvActive}`,
      `/accreditation-criteria?frameworkId=${FW.axActive}`,
      "/accreditation-criteria?frameworkId=afw-does-not-exist",
      `/accreditation-evidence-links?criterionId=${CRIT.rvTeachPlan}`,
      `/accreditation-evidence-links?criterionId=${CRIT.axCurr}`,
      "/accreditation-evidence-links?criterionId=acr-does-not-exist",
      `/accreditation-self-study-reports?frameworkId=${FW.rvActive}`,
      `/accreditation-self-study-reports?frameworkId=${FW.axActive}`,
      "/accreditation-self-study-reports?frameworkId=afw-does-not-exist",
    ];
    for (const route of routes) {
      await expectNotFoundWithoutLeak(await get(route), leak);
    }
  });

  it("scopes read-only staff to visible frameworks, accepted evidence and reports", async () => {
    const submitted = mockDb.accreditationSelfStudyReports.find(
      (row) => row.id === SSR.nbSubmitted,
    );
    expect(submitted).toBeDefined();
    if (submitted) {
      mockDb.accreditationSelfStudyReports.push(
        {
          ...submitted,
          id: "ass-nb-in-review-test",
          cycleLabel: "Confidential In-Review 2026",
          status: "in_review",
          approvedByStaffProfileId: null,
          approvedAt: null,
          submittedAt: null,
          outputFileId: null,
        },
        {
          ...submitted,
          id: "ass-nb-approved-test",
          cycleLabel: "Approved Interim 2026",
          status: "approved",
          submittedAt: null,
          outputFileId: null,
        },
      );
    }

    expect((await parse(await get("/accreditation-self-study-reports"), SelfStudyPage)).total).toBe(
      4,
    );

    const frameworks = await parse(
      await get("/accreditation-frameworks", USER.nbElena),
      FrameworkPage,
    );
    expect(frameworks.items.map((item) => item.id)).toEqual([FW.globalHeActive]);

    const criteria = await parse(await get("/accreditation-criteria", USER.nbElena), CriterionPage);
    expect(criteria.items.map((item) => item.id)).toEqual([
      CRIT.heCurr,
      CRIT.heCurrMap,
      CRIT.heRes,
      CRIT.heResOutputs,
      CRIT.heStaff,
    ]);

    const evidence = await parse(
      await get("/accreditation-evidence-links", USER.nbElena),
      EvidencePage,
    );
    expect(evidence.items.map((item) => item.id)).toEqual([
      EV.nbOutcomeFramework,
      EV.nbResearchProject,
    ]);
    expect(evidence.items.every((item) => item.status === "accepted")).toBe(true);

    const reports = await parse(
      await get("/accreditation-self-study-reports", USER.nbElena),
      SelfStudyPage,
    );
    expect(reports.items.map((item) => item.id)).toEqual([SSR.nbSubmitted, "ass-nb-approved-test"]);

    const leak = /Computing Programme|Computing Laboratory|Computing Pilot|Confidential In-Review/i;
    for (const hiddenRoute of [
      `/accreditation-criteria?frameworkId=${FW.nbDraft}`,
      `/accreditation-evidence-links?criterionId=${CRIT.nbDraftLabs}`,
      `/accreditation-self-study-reports?frameworkId=${FW.nbDraft}`,
    ]) {
      await expectNotFoundWithoutLeak(await get(hiddenRoute, USER.nbElena), leak);
    }
  });

  it("denies guardians and learners on every M72 endpoint", async () => {
    for (const userId of [USER.nbPatricia, USER.nbJordan]) {
      for (const route of ALL_ROUTES) {
        const res = await get(route, userId);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }
  });

  it("enforces M72 entitlement on every endpoint", async () => {
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === nb && row.moduleId === "M72"),
    );
    for (const route of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
