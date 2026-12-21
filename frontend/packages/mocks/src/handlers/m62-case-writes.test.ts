import {
  BehaviourIncidentSchema,
  SafeguardingCaseSchema,
  RiskSignalSchema,
  RiskSignalSettingSchema,
  WellbeingFileUploadSchema,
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
  key: string = crypto.randomUUID(),
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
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
  const opaque = await request("/risk-signal-setting", "PUT", {
    enabled: true,
    piaFileId: "pia-1",
  });
  expect(opaque.status).toBe(422);
  expect((await opaque.json()).error.details[0].path).toBe("piaFileId");
  const bytes = new TextEncoder().encode("PIA");
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const sha256 = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const response = await request("/wellbeing-files/uploads", "POST", {
    purpose: "pia",
    contentType: "application/pdf",
    sizeBytes: bytes.length,
    sha256,
  });
  expect(response.status).toBe(201);
  const upload = WellbeingFileUploadSchema.parse(await response.json());
  const form = new FormData();
  for (const [key, value] of Object.entries(upload.upload.fields)) form.append(key, value);
  form.append("file", new Blob([bytes], { type: "application/pdf" }));
  expect((await fetch(upload.upload.url, { method: "POST", body: form })).status).toBe(204);
  expect((await request(`/wellbeing-files/${upload.fileId}/complete`, "POST", {})).status).toBe(
    200,
  );
  expect(
    (await request("/risk-signal-setting", "PUT", { enabled: true, piaFileId: upload.fileId }))
      .status,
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
      ["/behaviour-incidents/id/escalate", "POST"],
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

it("escalates an incident once and preserves its case link", async () => {
  const now = new Date().toISOString();
  const staff = mockDb.roleProfiles.find(
    (row) => row.tenantId === TENANT.harmony && row.kind === "staff",
  )!;
  const incident = BehaviourIncidentSchema.parse({
    id: "incident-escalation-test",
    tenantId: TENANT.harmony,
    learnerIds: [LEARNER.hmMarcus],
    occurredAt: now,
    place: "Fictional place",
    severity: "low",
    narrative: "Private escalation narrative",
    actionTaken: null,
    guardianNotifiedAt: null,
    escalatedCaseId: null,
    reportedByStaffProfileId: staff.id,
    createdAt: now,
    updatedAt: now,
  });
  mockDb.behaviourIncidents.push(incident);
  const path = `/behaviour-incidents/${incident.id}`;
  const input = {
    learnerId: incident.learnerIds[0],
    category: "other",
    level: "concern",
    externalReferenceLast4: null,
  };
  const bad = await request(path + "/escalate", "POST", { ...input, learnerId: "missing" });
  expect(bad.status).toBe(422);
  expect((await bad.json()).error.details[0].path).toBe("learnerId");
  const missingKey = await request(
    path + "/escalate",
    "POST",
    input,
    TENANT.harmony,
    USER.hmWeiLing,
    "",
  );
  expect(missingKey.status).toBe(422);
  const foreignCase = mockDb.safeguardingCases.find(
    (row) => row.id === SAFEGUARDING_CASE.nbNoraOnline,
  )!;
  const foreign = BehaviourIncidentSchema.parse({
    ...incident,
    id: "foreign-incident-test",
    tenantId: foreignCase.tenantId,
    learnerIds: [foreignCase.learnerId],
    reportedByStaffProfileId: foreignCase.leadStaffProfileId,
  });
  mockDb.behaviourIncidents.push(foreign);
  expect((await request(`/behaviour-incidents/${foreign.id}/escalate`, "POST", input)).status).toBe(
    404,
  );
  const key = crypto.randomUUID();
  const before = mockDb.safeguardingCases.length;
  const response = await request(
    path + "/escalate",
    "POST",
    input,
    TENANT.harmony,
    USER.hmWeiLing,
    key,
  );
  expect(response.status).toBe(201);
  const row = SafeguardingCaseSchema.parse(await response.json());
  expect(row.status).toBe("open");
  expect(row.learnerId).toBe(input.learnerId);
  const replay = await request(
    path + "/escalate",
    "POST",
    input,
    TENANT.harmony,
    USER.hmWeiLing,
    key,
  );
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(row);
  expect(mockDb.safeguardingCases.length).toBe(before + 1);
  expect((await request(path + "/escalate", "POST", input)).status).toBe(409);
  const read = BehaviourIncidentSchema.parse(await (await request(path, "GET")).json());
  expect(read.escalatedCaseId).toBe(row.id);
});
