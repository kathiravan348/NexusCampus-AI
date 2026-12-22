import { Website, pageSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER, WEB_DRAFT, WEB_PAGE, WEB_SITE } from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const ROUTES = {
  "/websites": pageSchema(Website.SiteSchema),
  "/website-pages": pageSchema(Website.PageSchema),
  "/website-page-drafts": pageSchema(Website.PageDraftSuggestionSchema),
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
const setSite = (status: "draft" | "published") => {
  mockDb.websites = mockDb.websites.map((site) =>
    site.id === WEB_SITE.riversideSchool
      ? { ...site, status, publishedAt: status === "published" ? "2026-12-15T09:00:00Z" : null }
      : site,
  );
};

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M78 read handlers", () => {
  it("lists every endpoint for an admin and narrows with filters", async () => {
    const pages = mockDb.websitePages.filter((page) => page.siteId === WEB_SITE.riversideSchool);
    const byStatus = (status: string) =>
      pages.filter((page) => page.status === status).map((page) => page.id);
    expect(await ids("/websites")).toEqual([WEB_SITE.riversideSchool]);
    expect(await ids("/website-pages")).toEqual(pages.map((page) => page.id));
    expect(await ids("/website-pages", "?status=archived")).toEqual([WEB_PAGE.rvArchived]);
    expect(await ids("/website-pages", "?status=published")).toEqual(byStatus("published"));
    expect(await ids("/website-pages", "?locale=hi-IN")).toEqual(
      pages.filter((page) => page.locale === "hi-IN").map((page) => page.id),
    );
    expect(await ids("/website-page-drafts")).toEqual([WEB_DRAFT.rvPage, WEB_DRAFT.rvNews]);
    expect(await ids("/website-page-drafts", "?decision=accepted")).toEqual([WEB_DRAFT.rvNews]);
  });

  it("shows a reader published content only", async () => {
    setSite("published");
    const published = await ids("/website-pages", "?status=published");
    expect(published.length).toBeGreaterThan(0);
    expect(await ids("/websites", "", USER.rvTom)).toEqual([WEB_SITE.riversideSchool]);
    expect(await ids("/website-pages", "", USER.rvTom)).toEqual(published);
    expect(await ids("/website-pages", "?status=archived", USER.rvTom)).toEqual([]);
    expect((await get("/website-page-drafts", USER.rvTom)).status).toBe(403);

    setSite("draft");
    const query = `?siteId=${WEB_SITE.riversideSchool}`;
    expect(await ids("/websites", "", USER.rvTom)).toEqual([]);
    expect(await ids("/website-pages", "", USER.rvTom)).toEqual([]);
    expect((await get(`/website-pages${query}`, USER.rvTom)).status).toBe(404);
    expect(await ids("/websites", "?status=draft")).toEqual([WEB_SITE.riversideSchool]);
    expect(await ids("/website-pages", query)).toContain(WEB_PAGE.rvArchived);
  });

  it("keeps pages and drafts inside their own tenant", async () => {
    const nb = TENANT.northbridge;
    expect(await ids("/websites", "", USER.nbRobert, nb)).toEqual([WEB_SITE.northbridge]);
    expect(await ids("/website-pages", "", USER.nbRobert, nb)).toEqual([WEB_PAGE.nbHome]);
    expect(await ids("/website-page-drafts", "", USER.nbRobert, nb)).toEqual([]);
    for (const path of ["/website-pages", "/website-page-drafts"]) {
      expect((await get(`${path}?siteId=${WEB_SITE.littleSteps}`)).status, path).toBe(404);
    }
  });

  it("answers 400 for an unknown value", async () => {
    for (const path of [
      "/websites?status=gone",
      "/website-pages?status=gone",
      "/website-pages?locale=%3F%3F",
      "/website-page-drafts?decision=maybe",
    ]) {
      expect((await get(path)).status, path).toBe(400);
    }
  });

  it("opens each list only with its own right", async () => {
    const opened = async (code: string) => {
      resetMockDb();
      mockDb.roles = mockDb.roles.map((role) => ({
        ...role,
        permissions: [...role.permissions.filter((c) => !c.startsWith("m78.")), code],
      }));
      const statuses = await Promise.all(PATHS.map(async (path) => (await get(path)).status));
      expect(statuses.every((status) => status === 200 || status === 403)).toBe(true);
      return PATHS.filter((_, index) => statuses[index] === 200);
    };
    expect(await opened("m78.website.read")).toEqual(PATHS.slice(0, 2));
    expect(await opened("m78.website.manage")).toEqual(PATHS);
    expect(await opened("m78.pages.publish")).toEqual(PATHS);
  });

  it("denies families and tenants without the module", async () => {
    for (const path of PATHS) {
      for (const userId of [USER.rvGrace, USER.rvOliver]) {
        expect((await get(path, userId)).status, `${userId} ${path}`).toBe(403);
      }
    }
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M78"),
    );
    for (const path of PATHS) {
      const response = await get(path);
      expect(response.status, path).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
