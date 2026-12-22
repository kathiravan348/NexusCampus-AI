import {
  MobileAppBuildSchema,
  MobileAppProfileSchema,
  MobileAppReleaseSchema,
  MobileAppSigningKeyRefSchema,
  MobileAppStoreListingSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  APP_BUILD,
  APP_KEY,
  APP_LISTING,
  APP_PROFILE,
  APP_RELEASE,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const ROUTES = {
  "/mobile-app-profiles": pageSchema(MobileAppProfileSchema),
  "/mobile-app-builds": pageSchema(MobileAppBuildSchema),
  "/mobile-app-listings": pageSchema(MobileAppStoreListingSchema),
  "/mobile-app-releases": pageSchema(MobileAppReleaseSchema),
  "/mobile-app-signing-keys": pageSchema(MobileAppSigningKeyRefSchema),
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
  return ROUTES[path]
    .parse(await response.json())
    .items.map((row) => row.id)
    .sort();
}
const idsOf = (values: Readonly<Record<string, string>>, prefix: string) =>
  Object.entries(values)
    .filter(([key]) => key.startsWith(prefix))
    .map(([, id]) => id)
    .sort();

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M77 read handlers", () => {
  it("lists each tenant's own rows only", async () => {
    expect(await ids("/mobile-app-profiles")).toEqual([APP_PROFILE.riverside]);
    expect(await ids("/mobile-app-builds")).toEqual(idsOf(APP_BUILD, "rv"));
    expect(await ids("/mobile-app-listings")).toEqual(idsOf(APP_LISTING, "rv"));
    expect(await ids("/mobile-app-releases")).toEqual(idsOf(APP_RELEASE, "rv"));
    expect(await ids("/mobile-app-signing-keys")).toEqual(idsOf(APP_KEY, "rv"));

    const ls = [USER.lsPriya, TENANT.littleSteps] as const;
    expect(await ids("/mobile-app-profiles", "", ...ls)).toEqual([APP_PROFILE.littleSteps]);
    expect(await ids("/mobile-app-builds", "", ...ls)).toEqual(idsOf(APP_BUILD, "ls"));
    expect(await ids("/mobile-app-listings", "", ...ls)).toEqual(idsOf(APP_LISTING, "ls"));
    expect(await ids("/mobile-app-releases", "", ...ls)).toEqual(idsOf(APP_RELEASE, "ls"));
    expect(await ids("/mobile-app-signing-keys", "", ...ls)).toEqual(idsOf(APP_KEY, "ls"));
  });

  it("narrows with filters", async () => {
    const own = `?profileId=${APP_PROFILE.riverside}`;
    expect(await ids("/mobile-app-listings", `${own}&platform=ios`)).toEqual(
      idsOf(APP_LISTING, "rvIos"),
    );
    expect(await ids("/mobile-app-releases", `${own}&track=production`)).toEqual([
      APP_RELEASE.rvIosProduction,
    ]);
    expect(await ids("/mobile-app-signing-keys", `${own}&status=active`)).toEqual(
      [APP_KEY.rvIos, APP_KEY.rvAndroid].sort(),
    );
    for (const [path, status] of [
      ["/mobile-app-builds", "succeeded"],
      ["/mobile-app-profiles", "retired"],
    ] as const) {
      const response = await get(`${path}?status=${status}`);
      const { items } = ROUTES[path].parse(await response.json());
      expect(items.every((row) => row.status === status)).toBe(true);
    }
  });

  it("answers 404 for another tenant's profile and 400 for an unknown value", async () => {
    for (const path of PATHS.slice(1)) {
      const response = await get(`${path}?profileId=${APP_PROFILE.littleSteps}`);
      expect(response.status, path).toBe(404);
    }
    for (const path of [
      "/mobile-app-profiles?status=gone",
      "/mobile-app-builds?status=gone",
      "/mobile-app-listings?platform=desktop",
      "/mobile-app-releases?track=nightly",
      "/mobile-app-signing-keys?status=gone",
    ]) {
      expect((await get(path)).status, path).toBe(400);
    }
  });

  it("shows key references only to who may build or submit, and never key material", async () => {
    const opened = async (code: string) => {
      resetMockDb();
      mockDb.roles = mockDb.roles.map((role) => ({
        ...role,
        permissions: [...role.permissions.filter((c) => !c.startsWith("m77.")), code],
      }));
      const statuses = await Promise.all(PATHS.map(async (path) => (await get(path)).status));
      expect(statuses.every((status) => status === 200 || status === 403)).toBe(true);
      return PATHS.filter((_, index) => statuses[index] === 200);
    };
    expect(await opened("m77.apps.read")).toEqual(PATHS.slice(0, 4));
    expect(await opened("m77.apps.manage")).toEqual(PATHS);
    expect(await opened("m77.releases.submit")).toEqual(PATHS);
    resetMockDb();
    for (const path of PATHS) {
      const text = await (await get(path)).text();
      expect(text, path).not.toMatch(/password|privateKey|private_key|BEGIN |openbao|vault/i);
    }
  });

  it("denies other roles and tenants without the module", async () => {
    for (const path of PATHS) {
      for (const userId of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
        expect((await get(path, userId)).status, `${userId} ${path}`).toBe(403);
      }
    }
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M77"),
    );
    for (const path of PATHS) {
      const response = await get(path);
      expect(response.status, path).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
