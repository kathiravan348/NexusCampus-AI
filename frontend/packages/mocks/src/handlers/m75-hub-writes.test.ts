import { IntegrationConnectionSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { HUB_CONNECTION, HUB_SUGGESTION, TENANT, USER } from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const send = (method: string, path: string, body: unknown = {}) =>
  fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: rv,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
const service = (id: string) => `/integration-connections/${id}`;
const decide = (id: string, decision: string) =>
  send("POST", `/integration-mapping-suggestions/${id}/decision`, { decision });
const suggestion = (id: string) => mockDb.mappingSuggestions.find((row) => row.id === id)!;

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M75 services", () => {
  it("adds an unfinished service and takes nothing else from the body", async () => {
    const input = { kind: "other", name: "Library" };
    const made = await send("POST", "/integration-connections", input);
    expect(made.status).toBe(201);
    expect(IntegrationConnectionSchema.parse(await made.json())).toMatchObject({
      tenantId: rv,
      status: "draft",
      connectedAt: null,
    });
    const extra = { ...input, status: "connected" };
    expect((await send("POST", "/integration-connections", extra)).status).toBe(422);
  });

  it("stops the syncs of a service that is disconnected, and only then removes it", async () => {
    const id = HUB_CONNECTION.rvRoster;
    const states = () =>
      mockDb.syncJobs.filter((job) => job.connectionId === id).map(({ status }) => status);
    expect(states()).toEqual(["succeeded", "failed", "running", "queued"]);
    expect((await send("DELETE", service(id))).status).toBe(409);
    expect((await send("POST", `${service(id)}/disconnect`)).status).toBe(200);
    expect(states()).toEqual(["succeeded", "failed", "cancelled"]);
    expect((await send("POST", `${service(id)}/disconnect`)).status).toBe(409);
    expect((await send("DELETE", service(id))).status).toBe(200);
    expect(states()).toEqual([]);
    expect(
      [...mockDb.mappingSets, ...mockDb.mappingSuggestions].some((row) => row.connectionId === id),
    ).toBe(false);
  });
});

describe("M75 suggested matches", () => {
  it("are decided once, by a person, and change no matched field", async () => {
    const before = structuredClone(mockDb.mappingSets);
    expect((await decide(HUB_SUGGESTION.pending, "pending")).status).toBe(422);
    expect((await decide(HUB_SUGGESTION.pending, "accepted")).status).toBe(200);
    expect(suggestion(HUB_SUGGESTION.pending).decidedByStaffProfileId).not.toBeNull();
    expect((await decide(HUB_SUGGESTION.pending, "dismissed")).status).toBe(409);
    expect((await decide(HUB_SUGGESTION.dismissed, "accepted")).status).toBe(409);
    expect(mockDb.mappingSets).toEqual(before);
  });

  it.each([
    ["a matched Nexus field", { nexusField: "person.firstName" }],
    ["a matched outside field", { externalField: "givenName" }],
    ["a field accepted before", { entity: "class" as const, externalField: "classCode" }],
  ])("cannot be accepted for %s, only dismissed", async (_name, change) => {
    Object.assign(suggestion(HUB_SUGGESTION.pending), change);
    expect((await decide(HUB_SUGGESTION.pending, "accepted")).status).toBe(409);
    expect((await decide(HUB_SUGGESTION.pending, "dismissed")).status).toBe(200);
  });
});

describe("M75 hub access", () => {
  it("hides another institution's services, and needs the manage right", async () => {
    const calls = (id: string) =>
      Promise.all([
        send("POST", `${service(id)}/disconnect`),
        send("DELETE", service(id)),
        send("POST", "/integration-connections", { kind: "other", name: "Library" }),
        decide(HUB_SUGGESTION.pending, "accepted"),
      ]).then((answers) => answers.map(({ status }) => status));
    expect((await calls(HUB_CONNECTION.nb)).slice(0, 2)).toEqual([404, 404]);
    resetMockDb();
    for (const role of mockDb.roles) {
      role.permissions = role.permissions.filter((code) => code !== "m75.integrations.manage");
    }
    expect(await calls(HUB_CONNECTION.rvRoster)).toEqual([403, 403, 403, 403]);
  });
});
