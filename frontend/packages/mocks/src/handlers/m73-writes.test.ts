import {
  CatalogueAdoptionSchema,
  ComparisonSuggestionSchema,
  SharedCatalogueItemSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { GROUP, GROUP_CATALOGUE_ITEM, INSTITUTION, TENANT, USER } from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const ITEM = GROUP_CATALOGUE_ITEM;
const statusPath = (id: string) => `/group-catalogue-items/${id}/status`;

function post(
  path: string,
  body: unknown,
  {
    user = USER.rvHelen as string,
    tenant = rv as string,
    key = crypto.randomUUID() as string,
  } = {},
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      ...(key === "" ? {} : { "Idempotency-Key": key }),
    },
    body: JSON.stringify(body),
  });
}
function addSuggestion(id = "comparison-test") {
  mockDb.comparisonSuggestions = [
    ComparisonSuggestionSchema.parse({
      id,
      tenantId: rv,
      groupId: GROUP.riverside,
      kpiCodes: ["enrolment"],
      institutionIds: [INSTITUTION.riversideSchool, "institution-other"],
      periodFrom: "2026-10-01",
      periodTo: "2026-10-31",
      summary: "Enrolment differs between the two institutions.",
      reasons: ["Built from the group's totals only."],
      decision: "pending",
      decidedByStaffProfileId: null,
      decidedAt: null,
      createdAt: "2026-11-02T09:00:00Z",
    }),
  ];
  return `/comparison-suggestions/${id}/decision`;
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M73 write handlers", () => {
  it("records who decided on a comparison, once, and audits field names only", async () => {
    const path = addSuggestion();
    const response = await post(path, { decision: "accepted" });
    expect(response.status).toBe(200);
    const row = ComparisonSuggestionSchema.parse(await response.json());
    expect(row.decision).toBe("accepted");
    expect(row.decidedByStaffProfileId).not.toBeNull();
    expect((await post(path, { decision: "dismissed" })).status).toBe(409);
    const event = mockDb.auditEvents.filter((e) => e.tenantId === rv).at(-1);
    expect(event).toMatchObject({ action: "m73.comparison.decide", targetId: row.id });
    expect(JSON.stringify(event)).not.toContain("accepted");
  });

  it("moves an item from draft to published to retired and never back", async () => {
    const path = statusPath(ITEM.curriculum);
    expect((await post(path, { status: "retired" })).status).toBe(409);
    const published = SharedCatalogueItemSchema.parse(
      await (await post(path, { status: "published" })).json(),
    );
    expect(published.publishedAt).not.toBeNull();
    expect((await post(path, { status: "retired" })).status).toBe(200);
    expect((await post(path, { status: "published" })).status).toBe(409);
  });

  it("lets an institution use a published item once, at its current version", async () => {
    const body = { institutionId: INSTITUTION.riversideSchool, mode: "copy" };
    const response = await post("/catalogue-adoptions", { ...body, itemId: ITEM.content });
    expect(response.status).toBe(201);
    expect(CatalogueAdoptionSchema.parse(await response.json()).adoptedVersion).toBe(1);
    for (const itemId of [ITEM.content, ITEM.curriculum, ITEM.policies]) {
      expect((await post("/catalogue-adoptions", { ...body, itemId })).status, itemId).toBe(409);
    }
    const foreign = { ...body, itemId: ITEM.storeItems, institutionId: INSTITUTION.northbridge };
    expect((await post("/catalogue-adoptions", foreign)).status).toBe(404);
  });

  it("gives the same answer to a repeated request and changes nothing twice", async () => {
    const path = statusPath(ITEM.curriculum);
    const first = await post(path, { status: "published" }, { key: "same" });
    const events = mockDb.auditEvents.length;
    const again = await post(path, { status: "published" }, { key: "same" });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(await first.json());
    expect(mockDb.auditEvents).toHaveLength(events);
  });

  it("refuses without the right, for another tenant, without a key and with unknown fields", async () => {
    const path = statusPath(ITEM.curriculum);
    const publish = { status: "published" };
    const other = { user: USER.nbRobert, tenant: TENANT.northbridge };
    expect((await post(path, publish, other)).status).toBe(403);
    mockDb.groupCatalogueItems = mockDb.groupCatalogueItems.map((row) =>
      row.id === ITEM.messageTemplates ? { ...row, tenantId: TENANT.northbridge } : row,
    );
    expect((await post(statusPath(ITEM.messageTemplates), publish)).status).toBe(404);
    expect((await post(path, publish, { key: "" })).status).toBe(422);
    const extra = await post(path, { ...publish, tenantId: TENANT.northbridge });
    expect(extra.status).toBe(422);
    expect(JSON.stringify(await extra.json())).not.toContain(TENANT.northbridge);
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter((code) => code !== "m73.catalogue.manage");
    }
    expect((await post(path, publish)).status).toBe(403);
    expect((await post("/catalogue-adoptions", {})).status).toBe(403);
    expect(mockDb.groupCatalogueItems.find((r) => r.id === ITEM.curriculum)?.status).toBe("draft");
  });
});
