import {
  ApiClientSchema,
  IntegrationConnectionSchema,
  MappingSetSchema,
  MappingSuggestionSchema,
  SyncJobSchema,
  WebhookDeliverySchema,
  WebhookSubscriptionSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { HUB_CONNECTION, HUB_WEBHOOK, TENANT, USER } from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const nb = TENANT.northbridge;
const ROUTES = {
  "/integration-connections": pageSchema(IntegrationConnectionSchema),
  "/integration-sync-jobs": pageSchema(SyncJobSchema),
  "/integration-mapping-sets": pageSchema(MappingSetSchema),
  "/integration-mapping-suggestions": pageSchema(MappingSuggestionSchema),
  "/api-clients": pageSchema(ApiClientSchema),
  "/webhook-subscriptions": pageSchema(WebhookSubscriptionSchema),
  "/webhook-deliveries": pageSchema(WebhookDeliverySchema),
} as const;
type Path = keyof typeof ROUTES;
const PATHS = Object.keys(ROUTES) as Path[];

const get = (path: string, userId: string = USER.rvHelen, tenantId: string = rv) =>
  fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
async function total(path: Path, query = "", userId?: string, tenantId?: string) {
  const response = await get(`${path}${query}`, userId, tenantId);
  expect(response.status, `${path}${query}`).toBe(200);
  return ROUTES[path].parse(await response.json()).total;
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M75 read handlers", () => {
  it("lists every endpoint for an admin and narrows with filters", async () => {
    const roster = `?connectionId=${HUB_CONNECTION.rvRoster}`;
    expect(await total("/integration-connections")).toBe(2);
    expect(await total("/integration-connections", "?kind=lti")).toBe(1);
    expect(await total("/integration-sync-jobs")).toBe(4);
    expect(await total("/integration-sync-jobs", "?status=failed")).toBe(1);
    expect(await total("/integration-mapping-sets", roster)).toBe(1);
    expect(await total("/integration-mapping-suggestions")).toBe(3);
    expect(await total("/integration-mapping-suggestions", "?decision=pending")).toBe(1);
    expect(await total("/api-clients")).toBe(3);
    expect(await total("/api-clients", "?status=revoked")).toBe(1);
    expect(await total("/webhook-subscriptions")).toBe(2);
    expect(await total("/webhook-subscriptions", "?status=disabled")).toBe(1);
    expect(await total("/webhook-deliveries")).toBe(4);
    expect(await total("/webhook-deliveries", "?status=abandoned")).toBe(1);
  });

  it("keeps rows without a tenant id inside their own tenant", async () => {
    for (const path of [
      "/integration-sync-jobs",
      "/integration-mapping-sets",
      "/integration-mapping-suggestions",
      "/webhook-deliveries",
    ] as const) {
      expect(await total(path, "", USER.nbRobert, nb), path).toBe(0);
    }
    for (const path of [
      `/integration-sync-jobs?connectionId=${HUB_CONNECTION.nb}`,
      `/integration-mapping-sets?connectionId=${HUB_CONNECTION.nb}`,
      `/integration-mapping-suggestions?connectionId=${HUB_CONNECTION.nb}`,
      `/webhook-deliveries?subscriptionId=${HUB_WEBHOOK.ls}`,
    ]) {
      expect((await get(path)).status, path).toBe(404);
    }
  });

  it("answers 400 for an unknown value and never sends a secret", async () => {
    for (const path of [
      "/integration-connections?kind=fax",
      "/integration-sync-jobs?status=lost",
      "/integration-mapping-suggestions?decision=maybe",
      "/api-clients?status=gone",
      "/webhook-subscriptions?status=gone",
      "/webhook-deliveries?status=gone",
    ]) {
      expect((await get(path)).status, path).toBe(400);
    }
    for (const path of PATHS) {
      const text = await (await get(path)).text();
      expect(text, path).not.toMatch(
        /"(secret|signingSecret|secretHash|password|token)"|openbao|vault/i,
      );
    }
  });

  it("opens each list only with its own right", async () => {
    const opened = async (code: string) => {
      resetMockDb();
      mockDb.roles = mockDb.roles.map((role) => ({
        ...role,
        permissions: [...role.permissions.filter((c) => !c.startsWith("m75.")), code],
      }));
      const statuses = await Promise.all(PATHS.map(async (path) => (await get(path)).status));
      expect(statuses.every((status) => status === 200 || status === 403)).toBe(true);
      return PATHS.filter((_, index) => statuses[index] === 200);
    };
    expect(await opened("m75.integrations.read")).toEqual(PATHS.slice(0, 3));
    expect(await opened("m75.integrations.manage")).toEqual(PATHS.slice(0, 4));
    expect(await opened("m75.apiclients.manage")).toEqual(["/api-clients"]);
    expect(await opened("m75.webhooks.manage")).toEqual(PATHS.slice(5));
  });

  it("denies other roles and tenants without the module", async () => {
    for (const path of PATHS) {
      for (const userId of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
        expect((await get(path, userId)).status, `${userId} ${path}`).toBe(403);
      }
    }
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M75"),
    );
    for (const path of PATHS) {
      const response = await get(path);
      expect(response.status, path).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
