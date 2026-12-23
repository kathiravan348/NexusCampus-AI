import {
  CatalogueAdoptionSchema,
  ComparisonSuggestionSchema,
  SharedCatalogueItemSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  GROUP,
  GROUP_CATALOGUE_ITEM,
  GROUP_SETTING,
  INSTITUTION,
  ROYALTY_STATEMENT,
  SETTING_OVERRIDE,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const ITEM = GROUP_CATALOGUE_ITEM;
const statusPath = (id: string) => `/group-catalogue-items/${id}/status`;

function post(
  path: string,
  body: unknown,
  {
    method = "POST",
    user = USER.rvHelen as string,
    tenant = rv as string,
    key = crypto.randomUUID() as string,
  } = {},
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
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

  it("changes known settings within their limits and never locks over an own value", async () => {
    const patch = (id: string, body: unknown) =>
      post(`/group-settings/${id}`, body, { method: "PATCH" });
    expect((await patch(GROUP_SETTING.fees, { value: 9, lock: "default" })).status).toBe(200);
    expect((await patch(GROUP_SETTING.fees, { value: 9, lock: "locked" })).status).toBe(409);
    for (const value of [61, -1, "9", 1.5, null]) {
      const refused = await patch(GROUP_SETTING.fees, { value, lock: "default" });
      expect(refused.status, String(value)).toBe(422);
    }
    mockDb.groupSettings = mockDb.groupSettings.map((row) =>
      row.id === GROUP_SETTING.fees ? { ...row, key: "fees.unknown_thing" } : row,
    );
    expect((await patch(GROUP_SETTING.fees, { value: 9, lock: "default" })).status).toBe(422);
  });

  it("gives an institution its own value, replaces it and takes it away", async () => {
    const own = (id: string, value: unknown, institutionId: string = INSTITUTION.riversideSchool) =>
      post(`/group-settings/${id}/overrides`, { institutionId, value });
    expect((await own(GROUP_SETTING.attendance, 5)).status).toBe(409);
    expect((await own(GROUP_SETTING.fees, 5, INSTITUTION.northbridge)).status).toBe(404);
    expect((await own(GROUP_SETTING.fees, 3)).status).toBe(200);
    expect(mockDb.settingOverrides).toHaveLength(1);
    expect((await own(GROUP_SETTING.locale, "hi-IN")).status).toBe(201);
    const path = `/setting-overrides/${SETTING_OVERRIDE.fees}`;
    expect((await post(path, undefined, { method: "DELETE" })).status).toBe(200);
    expect((await post(path, undefined, { method: "DELETE" })).status).toBe(404);
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter((code) => code !== "m73.settings.manage");
    }
    expect((await own(GROUP_SETTING.fees, 4)).status).toBe(403);
  });

  it("issues a draft once and never changes a sent statement", async () => {
    const issue = (id: string) => post(`/royalty-statements/${id}/issue`, undefined);
    const correct = (id: string, body: unknown) =>
      post(`/royalty-statements/${id}/corrections`, body);
    const S = ROYALTY_STATEMENT;
    expect((await issue(S.draft)).status).toBe(200);
    expect((await issue(S.draft)).status).toBe(409);
    const before = mockDb.royaltyStatements;
    // Paid, already replaced, a fixed monthly amount, or the same fees again: nothing to correct.
    for (const id of [S.paid, S.issued, S.draft]) {
      expect((await correct(id, { baseMinor: 1 })).status, id).toBe(409);
    }
    expect((await correct(S.correction, { baseMinor: 605_005 })).status).toBe(409);
    for (const body of [{ baseMinor: -1 }, { baseMinor: 1.5 }, { baseMinor: 1, royaltyMinor: 0 }]) {
      expect((await correct(S.correction, body)).status, JSON.stringify(body)).toBe(422);
    }
    expect(mockDb.royaltyStatements).toEqual(before);
    expect((await correct(S.correction, { baseMinor: 600_001 })).status).toBe(201);
    expect(mockDb.royaltyStatements.slice(0, -1)).toEqual(before);
    expect(mockDb.royaltyStatements.at(-1)).toMatchObject({
      royaltyMinor: 21_000,
      correctsStatementId: S.correction,
      providerReference: null,
    });
    const audit = mockDb.auditEvents.at(-1);
    expect(JSON.stringify(audit)).not.toMatch(/600001|21000/);
  });

  it("keeps royalty writes to franchise managers of the own tenant", async () => {
    const path = `/royalty-statements/${ROYALTY_STATEMENT.draft}/issue`;
    mockDb.royaltyStatements = mockDb.royaltyStatements.map((row) =>
      row.id === ROYALTY_STATEMENT.draft ? { ...row, tenantId: TENANT.northbridge } : row,
    );
    expect((await post(path, undefined)).status).toBe(404);
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter((code) => code !== "m73.franchise.manage");
    }
    expect((await post(path, undefined)).status).toBe(403);
  });
});
