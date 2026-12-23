import { ApiClientSecretIssuedSchema, WebhookSecretIssuedSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { HUB_API_CLIENT, HUB_WEBHOOK, TENANT, USER } from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const send = (method: string, path: string, body?: unknown, key: string = crypto.randomUUID()) =>
  fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: rv,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Idempotency-Key": key,
    },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
const client = { name: "Reader", scopes: ["m01.institution.read"], rateLimitPerMinute: 60 };
const hook = { url: "https://hooks.riverside.example/in", eventTypes: ["m17.roll.marked"] };
const drop = (code: string) => {
  for (const role of mockDb.roles) role.permissions = role.permissions.filter((x) => x !== code);
};
/** Everything the mock keeps and everything a list answers. */
const everywhere = async () =>
  JSON.stringify(mockDb) +
  (await (await send("GET", "/api-clients")).text()) +
  (await (await send("GET", "/webhook-subscriptions")).text());

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M75 API clients", () => {
  it("gives a secret once: not in a list, a log or a second answer", async () => {
    const key = crypto.randomUUID();
    const made = await send("POST", "/api-clients", client, key);
    expect(made.status).toBe(201);
    const { secret, clientId } = ApiClientSecretIssuedSchema.parse(await made.json());
    const row = mockDb.apiClients.find((x) => x.clientId === clientId)!;
    expect(row).toMatchObject({ tenantId: rv, status: "active", secretLast4: secret.slice(-4) });
    const again = await send("POST", "/api-clients", client, key);
    expect(again.status).toBe(409);
    expect(await again.text()).not.toContain(secret);
    expect(mockDb.apiClients.filter((x) => x.name === "Reader")).toHaveLength(1);
    expect(await everywhere()).not.toContain(secret);

    const next = ApiClientSecretIssuedSchema.parse(
      await (await send("POST", `/api-clients/${row.id}/secret`)).json(),
    );
    expect(next.clientId).toBe(clientId);
    expect(next.secret).not.toBe(secret);
    expect(await everywhere()).not.toContain(next.secret);
  });

  it("hands on only rights that the maker holds and that are not sensitive", async () => {
    const offered = (await (await send("GET", "/api-client-scopes")).json()) as {
      code: string;
      sensitive: boolean;
    }[];
    const codes = offered.map(({ code }) => code);
    expect(codes).toContain("m01.institution.read");
    expect(offered.some(({ sensitive }) => sensitive)).toBe(false);
    expect(codes.filter((code) => code.startsWith("m75."))).toEqual([]);
    expect(codes.filter((code) => /^m02\./.test(code) && !code.endsWith(".read"))).toEqual([]);
    const refused = ["m75.apiclients.manage", "m02.role.manage", "m80.access.read", "m99.x.read"];
    for (const code of refused) {
      const scopes = ["m01.institution.read", code];
      const answer = await send("POST", "/api-clients", { ...client, scopes });
      expect(answer.ok, code).toBe(false);
    }
    drop("m01.institution.read");
    expect((await send("POST", "/api-clients", client)).ok).toBe(false);
    expect(mockDb.apiClients.some((x) => x.name === "Reader")).toBe(false);
  });

  it("pauses, resumes, and revokes for good", async () => {
    const path = `/api-clients/${HUB_API_CLIENT.rvActive}`;
    const set = async (status: string) => (await send("POST", `${path}/status`, { status })).status;
    expect(await set("suspended")).toBe(200);
    expect(await set("suspended")).toBe(409);
    expect(await set("active")).toBe(200);
    expect(await set("revoked")).toBe(200);
    expect(await set("active")).toBe(409);
    expect((await send("POST", `${path}/secret`)).status).toBe(409);
  });
});

describe("M75 webhooks", () => {
  it("goes only to a public HTTPS host by name", async () => {
    for (const url of [
      "http://hooks.example.org/in",
      "https://localhost/in",
      "https://server/in",
      "https://10.0.0.8/in",
      "https://2130706433/in",
      "https://0x7f.1/in",
      "https://[::1]/in",
      "https://nexus.internal/in",
      "https://db.local./in",
      "https://hooks.example.org:8443/in",
      "https://user:pass@hooks.example.org/in",
    ]) {
      expect((await send("POST", "/webhook-subscriptions", { ...hook, url })).status, url).toBe(
        422,
      );
    }
    const eventTypes = ["m61.health.changed"];
    expect((await send("POST", "/webhook-subscriptions", { ...hook, eventTypes })).status).toBe(
      422,
    );
  });

  it("gives its secret once, and can be paused, resumed and deleted", async () => {
    const key = crypto.randomUUID();
    const made = await send("POST", "/webhook-subscriptions", hook, key);
    const { id, secret } = WebhookSecretIssuedSchema.parse(await made.json());
    expect((await send("POST", "/webhook-subscriptions", hook, key)).status).toBe(409);
    expect(await everywhere()).not.toContain(secret);
    const next = await send("POST", `/webhook-subscriptions/${id}/secret`);
    expect(await everywhere()).not.toContain(
      WebhookSecretIssuedSchema.parse(await next.json()).secret,
    );

    const disabled = `/webhook-subscriptions/${HUB_WEBHOOK.rvDisabled}/status`;
    expect((await send("POST", disabled, { status: "disabled" })).status).toBe(422);
    expect((await send("POST", disabled, { status: "active" })).status).toBe(200);
    const path = `/webhook-subscriptions/${HUB_WEBHOOK.rvActive}`;
    expect((await send("DELETE", path)).status).toBe(200);
    expect(mockDb.webhookDeliveries.some((x) => x.subscriptionId === HUB_WEBHOOK.rvActive)).toBe(
      false,
    );
  });
});

describe("M75 access", () => {
  it("hides another institution's rows, and needs each right", async () => {
    const calls = (clientId: string, webhookId: string) =>
      Promise.all([
        send("POST", `/api-clients/${clientId}/secret`),
        send("POST", `/api-clients/${clientId}/status`, { status: "revoked" }),
        send("POST", `/webhook-subscriptions/${webhookId}/secret`),
        send("POST", `/webhook-subscriptions/${webhookId}/status`, { status: "active" }),
        send("DELETE", `/webhook-subscriptions/${webhookId}`),
      ]).then((answers) => answers.map(({ status }) => status));
    expect(await calls(HUB_API_CLIENT.ls, HUB_WEBHOOK.ls)).toEqual([404, 404, 404, 404, 404]);
    drop("m75.apiclients.manage");
    drop("m75.webhooks.manage");
    expect(await calls(HUB_API_CLIENT.rvActive, HUB_WEBHOOK.rvActive)).toEqual([
      403, 403, 403, 403, 403,
    ]);
    expect((await send("GET", "/api-client-scopes")).status).toBe(403);
    expect((await send("POST", "/api-clients", client)).status).toBe(403);
    expect((await send("POST", "/webhook-subscriptions", hook)).status).toBe(403);
  });
});
