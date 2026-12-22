import {
  CatalogueAdoptionSchema,
  ComparisonSuggestionSchema,
  FranchiseAgreementSchema,
  GroupKpiValueSchema,
  InheritedSettingSchema,
  RoyaltyStatementSchema,
  SettingOverrideSchema,
  SharedCatalogueItemSchema,
  pageSchema,
  type Page,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  CAMPUS,
  FRANCHISE_AGREEMENT,
  GROUP_CATALOGUE_ITEM,
  INSTITUTION,
  ROYALTY_STATEMENT,
  TENANT,
  USER,
  roleId,
} from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const rv = TENANT.riverside;
const ROUTES = {
  "/group-kpis": pageSchema(GroupKpiValueSchema),
  "/comparison-suggestions": pageSchema(ComparisonSuggestionSchema),
  "/group-catalogue-items": pageSchema(SharedCatalogueItemSchema),
  "/catalogue-adoptions": pageSchema(CatalogueAdoptionSchema),
  "/group-settings": pageSchema(InheritedSettingSchema),
  "/setting-overrides": pageSchema(SettingOverrideSchema),
  "/franchise-agreements": pageSchema(FranchiseAgreementSchema),
  "/royalty-statements": pageSchema(RoyaltyStatementSchema),
} as const;
const PATHS = Object.keys(ROUTES) as (keyof typeof ROUTES)[];

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}
async function rows<P extends keyof typeof ROUTES>(path: P, query = "") {
  const response = await get(`${path}${query}`);
  expect(response.status, `${path}${query}`).toBe(200);
  const schema = ROUTES[path] as unknown as Parser<
    Page<ReturnType<(typeof ROUTES)[P]["parse"]>["items"][number]>
  >;
  return schema.parse(await response.json()).items;
}
/** Leave the Riverside admin role with exactly these M73 rights. */
function setRights(...codes: string[]) {
  mockDb.roles = mockDb.roles.map((role) =>
    role.tenantId === rv
      ? {
          ...role,
          permissions: [...role.permissions.filter((c) => !c.startsWith("m73.")), ...codes],
        }
      : role,
  );
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M73 read handlers", () => {
  it("lists every endpoint for a group admin and hides suppressed cells", async () => {
    const totals = await Promise.all(PATHS.map(async (path) => (await rows(path)).length));
    expect(Object.fromEntries(PATHS.map((path, i) => [path, totals[i]]))).toEqual({
      "/group-kpis": 32,
      "/comparison-suggestions": 0,
      "/group-catalogue-items": 7,
      "/catalogue-adoptions": 2,
      "/group-settings": 3,
      "/setting-overrides": 1,
      "/franchise-agreements": 2,
      "/royalty-statements": 4,
    });
    const suppressed = (await rows("/group-kpis")).filter((row) => row.suppressed);
    expect(suppressed).toHaveLength(2);
    expect(suppressed.every((row) => row.value === null)).toBe(true);
  });

  it("narrows rows with each filter", async () => {
    const campus = await rows("/group-kpis", `?code=enrolment&campusId=${CAMPUS.riversideNorth}`);
    expect(campus.map((row) => row.value)).toEqual([120]);
    const school = `?institutionId=${INSTITUTION.riversideSchool}`;
    expect(await rows("/group-kpis", school)).toHaveLength(24);
    expect(await rows("/setting-overrides", school)).toHaveLength(1);
    expect(await rows("/franchise-agreements", school)).toHaveLength(2);
    expect((await rows("/group-catalogue-items", "?kind=policies")).map((row) => row.id)).toEqual([
      GROUP_CATALOGUE_ITEM.policies,
    ]);
    expect(
      await rows("/catalogue-adoptions", `?itemId=${GROUP_CATALOGUE_ITEM.feeHeads}`),
    ).toHaveLength(1);
    expect(
      (
        await rows(
          "/royalty-statements",
          `?agreementId=${FRANCHISE_AGREEMENT.percent}&status=issued`,
        )
      ).map((row) => row.id),
    ).toEqual([ROYALTY_STATEMENT.issued, ROYALTY_STATEMENT.correction]);
    expect(await rows("/comparison-suggestions", "?decision=pending")).toEqual([]);
  });

  it("answers 400 for an unknown value and 404 for another tenant's id", async () => {
    for (const path of [
      "/group-kpis?code=salary",
      "/group-catalogue-items?kind=people",
      "/group-catalogue-items?status=gone",
      "/royalty-statements?status=lost",
      "/comparison-suggestions?decision=maybe",
    ]) {
      expect((await get(path)).status, path).toBe(400);
    }
    mockDb.franchiseAgreements.push({
      ...mockDb.franchiseAgreements[0]!,
      id: "fra-elsewhere",
      tenantId: TENANT.northbridge,
    });
    for (const path of [
      `/group-kpis?institutionId=${INSTITUTION.northbridge}`,
      `/group-kpis?campusId=${CAMPUS.northbridge}`,
      `/setting-overrides?institutionId=${INSTITUTION.northbridge}`,
      `/franchise-agreements?institutionId=${INSTITUTION.northbridge}`,
      "/royalty-statements?agreementId=fra-elsewhere",
      "/catalogue-adoptions?itemId=unknown",
    ]) {
      expect((await get(path)).status, path).toBe(404);
    }
    expect((await rows("/franchise-agreements")).map((row) => row.tenantId)).toEqual([rv, rv]);
  });

  it("keeps franchise money and catalogue drafts behind their own rights", async () => {
    mockDb.groupCatalogueItems[0] = {
      ...mockDb.groupCatalogueItems[0]!,
      status: "draft",
      publishedAt: null,
    };
    const draftId = mockDb.groupCatalogueItems[0].id;
    expect((await rows("/group-catalogue-items")).map((row) => row.id)).toContain(draftId);

    setRights("m73.group.read");
    expect((await get("/franchise-agreements")).status).toBe(403);
    expect((await get("/royalty-statements")).status).toBe(403);
    expect((await rows("/group-catalogue-items")).map((row) => row.id)).not.toContain(draftId);
    expect((await rows("/catalogue-adoptions")).map((row) => row.itemId)).not.toContain(draftId);
    expect((await get(`/catalogue-adoptions?itemId=${draftId}`)).status).toBe(404);

    setRights("m73.franchise.manage");
    expect(await rows("/royalty-statements")).toHaveLength(4);
    expect((await get("/group-kpis")).status).toBe(403);
    expect((await get("/group-settings")).status).toBe(403);
  });

  it("denies other roles and tenants without the module", async () => {
    const people = { teacher: USER.rvAmira, guardian: USER.rvGrace, learner: USER.rvOliver };
    for (const [key, userId] of Object.entries(people)) {
      expect(
        mockDb.roleAssignments.some(
          (row) => row.userId === userId && row.roleId === roleId(rv, key as "teacher"),
        ),
        key,
      ).toBe(true);
      for (const path of PATHS)
        expect((await get(path, userId)).status, `${key} ${path}`).toBe(403);
    }
    for (const path of PATHS) {
      const response = await get(path, USER.nbRobert, TENANT.northbridge);
      expect(response.status, path).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
