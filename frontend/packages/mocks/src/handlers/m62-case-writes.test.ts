import {
  SafeguardingCaseSchema,
  RiskSignalSchema,
  RiskSignalSettingSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, RISK_SIGNAL, SAFEGUARDING_CASE, TENANT, USER } from "../fixtures";
import { server } from "../node";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

function request(
  path: string,
  method: string,
  body?: unknown,
  tenant: string = TENANT.harmony,
  user: string = USER.hmWeiLing,
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

it("opens, appends chronology, closes, and refuses subsequent changes", async () => {
  const response = await request("/safeguarding-cases", "POST", {
    learnerId: LEARNER.hmMarcus,
    category: "neglect",
    level: "concern",
    externalReferenceLast4: null,
  });
  expect(response.status).toBe(201);
  const row = SafeguardingCaseSchema.parse(await response.json());
  const path = `/safeguarding-cases/${row.id}`;
  const entry = { at: new Date().toISOString(), kind: "action", text: "Private chronology" };
  expect((await request(path + "/chronology", "POST", entry)).status).toBe(201);
  expect((await request(path, "PATCH", { status: "closed" })).status).toBe(200);
  const denied = await request(path + "/chronology", "POST", entry);
  expect(denied.status).toBe(409);
  expect(await denied.text()).not.toContain(entry.text);
  expect((await request(path, "PATCH", { level: "referral" })).status).toBe(409);
  expect(JSON.stringify(mockDb.auditEvents)).not.toContain(entry.text);
  expect(
    (
      await request(`/safeguarding-cases/${SAFEGUARDING_CASE.nbNoraOnline}`, "PATCH", {
        level: "referral",
      })
    ).status,
  ).toBe(404);
});

it("decides signals only while enabled and requires a PIA to switch on", async () => {
  const path = `/risk-signals/${RISK_SIGNAL.hmRachelPending}/decide`;
  expect((await request(path, "POST", { decision: "acted_on" })).status).toBe(200);
  expect((await request(path, "POST", { decision: "dismissed" })).status).toBe(409);
  expect(
    (await request("/risk-signal-setting", "PUT", { enabled: true, piaFileId: null })).status,
  ).toBe(422);
  expect(
    (await request("/risk-signal-setting", "PUT", { enabled: false, piaFileId: null })).status,
  ).toBe(200);
  const list = await request("/risk-signals", "GET");
  expect(pageSchema(RiskSignalSchema).parse(await list.json()).items).toEqual([]);
  expect((await request(path, "POST", { decision: "dismissed" })).status).toBe(404);
  expect(
    (await request("/risk-signal-setting", "PUT", { enabled: true, piaFileId: "pia-1" })).status,
  ).toBe(200);
  expect(
    RiskSignalSettingSchema.parse(await (await request("/risk-signal-setting", "GET")).json())
      .enabled,
  ).toBe(true);
});

it("denies unentitled and restricted users", async () => {
  for (const user of [USER.rvGrace, USER.rvOliver]) {
    for (const [path, method] of [
      ["/safeguarding-cases", "POST"],
      ["/safeguarding-cases/id", "PATCH"],
      ["/safeguarding-cases/id/chronology", "POST"],
      ["/risk-signals/id/decide", "POST"],
      ["/risk-signal-setting", "PUT"],
    ]) {
      expect((await request(path!, method!, {}, TENANT.riverside, user)).status).toBe(403);
    }
  }
  mockDb.entitlements = mockDb.entitlements.filter(
    (row) => !(row.tenantId === TENANT.harmony && row.moduleId === "M62"),
  );
  expect((await request("/risk-signal-setting", "PUT", {})).status).toBe(403);
});
