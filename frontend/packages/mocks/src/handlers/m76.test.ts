import {
  ExtensionInstallSchema,
  ExtensionReviewSchema,
  ExtensionVersionSchema,
  MarketplaceExtensionSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { MKT_EXTENSION, MKT_INSTALL, MKT_VERSION, TENANT, USER } from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const ROUTES = {
  "/marketplace-extensions": pageSchema(MarketplaceExtensionSchema),
  "/extension-versions": pageSchema(ExtensionVersionSchema),
  "/extension-reviews": pageSchema(ExtensionReviewSchema),
  "/extension-installs": pageSchema(ExtensionInstallSchema),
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

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M76 read handlers", () => {
  it("lists every endpoint for an admin and narrows with filters", async () => {
    expect(await ids("/marketplace-extensions")).toHaveLength(4);
    expect(await ids("/marketplace-extensions", "?kind=theme")).toEqual([MKT_EXTENSION.theme]);
    expect(await ids("/extension-versions")).toHaveLength(4);
    expect(await ids("/extension-reviews")).toHaveLength(4);
    expect(await ids("/extension-reviews", `?versionId=${MKT_VERSION.library}`)).toHaveLength(1);
    expect(await ids("/extension-installs")).toEqual([
      MKT_INSTALL.rvInstalled,
      MKT_INSTALL.rvRequested,
    ]);
    expect(await ids("/extension-installs", "?status=requested")).toEqual([
      MKT_INSTALL.rvRequested,
    ]);
  });

  it("hides versions still in review and extensions that are not listed", async () => {
    expect(await ids("/marketplace-extensions")).not.toContain(MKT_EXTENSION.withdrawn);
    expect(await ids("/extension-versions", `?extensionId=${MKT_EXTENSION.timetable}`)).toEqual([
      MKT_VERSION.timetable,
    ]);
    for (const path of [
      `/extension-versions?extensionId=${MKT_EXTENSION.withdrawn}`,
      `/extension-reviews?versionId=${MKT_VERSION.timetableUpdate}`,
      `/extension-reviews?versionId=${MKT_VERSION.withdrawn}`,
    ]) {
      expect((await get(path)).status, path).toBe(404);
    }
  });

  it("keeps a withdrawn extension visible where the tenant has an install row", async () => {
    mockDb.extensionInstalls = mockDb.extensionInstalls.map((row) =>
      row.id === MKT_INSTALL.ax ? { ...row, tenantId: rv } : row,
    );
    expect(await ids("/marketplace-extensions")).toContain(MKT_EXTENSION.withdrawn);
    expect(await ids("/extension-versions")).toContain(MKT_VERSION.withdrawn);
    expect(await ids("/extension-versions")).not.toContain(MKT_VERSION.timetableUpdate);
  });

  it("lists only the viewer's own tenant's installs", async () => {
    expect(await ids("/extension-installs", "", USER.nbRobert, TENANT.northbridge)).toEqual([
      MKT_INSTALL.nb,
    ]);
    expect(await ids("/extension-installs", "", USER.lsPriya, TENANT.littleSteps)).toEqual([
      MKT_INSTALL.ls,
    ]);
    expect(await ids("/extension-installs", `?tenantId=${TENANT.northbridge}`)).toEqual([
      MKT_INSTALL.rvInstalled,
      MKT_INSTALL.rvRequested,
    ]);
  });

  it("answers 400 for an unknown value", async () => {
    expect((await get("/marketplace-extensions?kind=game")).status).toBe(400);
    expect((await get("/extension-installs?status=lost")).status).toBe(400);
  });

  it("opens each list only with its own right", async () => {
    const opened = async (code: string) => {
      resetMockDb();
      mockDb.roles = mockDb.roles.map((role) => ({
        ...role,
        permissions: [...role.permissions.filter((c) => !c.startsWith("m76.")), code],
      }));
      const statuses = await Promise.all(PATHS.map(async (path) => (await get(path)).status));
      expect(statuses.every((status) => status === 200 || status === 403)).toBe(true);
      return PATHS.filter((_, index) => statuses[index] === 200);
    };
    expect(await opened("m76.marketplace.read")).toEqual(PATHS.slice(0, 2));
    expect(await opened("m76.extensions.install")).toEqual(PATHS);
    expect(await opened("m76.extensions.approve")).toEqual(PATHS);
  });

  it("denies other roles and tenants without the module", async () => {
    for (const path of PATHS) {
      for (const userId of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
        expect((await get(path, userId)).status, `${userId} ${path}`).toBe(403);
      }
    }
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M76"),
    );
    for (const path of PATHS) {
      const response = await get(path);
      expect(response.status, path).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
