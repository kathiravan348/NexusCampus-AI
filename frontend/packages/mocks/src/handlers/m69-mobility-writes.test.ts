import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, roleId } from "../fixtures";
import { server } from "../node";

const tenant = TENANT.northbridge;
function write(
  path: string,
  body: unknown,
  method = "POST",
  role: "admin" | "teacher" | "learner" | "guardian" = "admin",
  key: string = crypto.randomUUID(),
  tenantId: string = tenant,
) {
  const user = mockDb.roleAssignments.find(
    (r) => r.tenantId === tenantId && r.roleId === roleId(tenantId, role),
  )!;
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: user.userId,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

it("activates an agreement, nominates once and accepts an enrolment", async () => {
  const learner = mockDb.learners.find((l) => l.tenantId === tenant)!;
  const added = await write("/exchange-agreements", {
    partnerName: "Test University",
    partnerCountry: "GB",
    direction: "outbound",
    startsOn: "2026-01-01",
    endsOn: "2030-01-01",
    seatsPerYear: 4,
    creditSystem: "ects",
  });
  expect(added.status).toBe(201);
  const agreement = await added.json();
  expect(
    (await write(`/exchange-agreements/${agreement.id}`, { status: "active" }, "PATCH")).status,
  ).toBe(200);
  const body = {
    agreementId: agreement.id,
    learnerId: learner.id,
    direction: "outbound",
    term: "Spring",
  };
  expect((await write("/exchange-enrolments", { ...body, direction: "inbound" })).status).toBe(409);
  const nominated = await write("/exchange-enrolments", body);
  expect(nominated.status).toBe(201);
  const enrolment = await nominated.json();
  expect((await write("/exchange-enrolments", body)).status).toBe(409);
  expect(
    (await write(`/exchange-enrolments/${enrolment.id}/status`, { status: "accepted" })).status,
  ).toBe(200);
});

it("records human decisions once and preserves checklist items", async () => {
  const transfer = mockDb.creditTransfers.find(
    (t) => t.tenantId === tenant && t.status === "requested",
  )!;
  const path = `/credit-transfers/${transfer.id}/decide`;
  const body = { decision: "approved", grantedCredits: 3, mappedCourseId: null };
  expect((await write(path, { ...body, decision: "rejected", grantedCredits: null })).status).toBe(
    422,
  );
  const before = mockDb.auditEvents.length;
  const decision = await write(path, body);
  expect(decision.status).toBe(200);
  expect(await decision.json()).toMatchObject({
    status: "approved",
    grantedCredits: 3,
    decidedByStaffProfileId: expect.any(String),
  });
  expect(mockDb.auditEvents).toHaveLength(before + 1);
  expect(mockDb.auditEvents.at(-1)).toMatchObject({
    moduleId: "M69",
    action: "m69.transfer.decide",
    targetId: transfer.id,
  });
  expect((await write(path, body)).status).toBe(409);
  const second = { ...transfer, id: "transfer-test-rejected" };
  mockDb.creditTransfers.push(second);
  expect(
    (
      await write(`/credit-transfers/${second.id}/decide`, {
        decision: "rejected",
        mappedCourseId: null,
        reason: "No matching course",
      })
    ).status,
  ).toBe(200);
  const checklist = mockDb.mobilityChecklists.find(
    (c) => c.tenantId === tenant && c.decision === "pending",
  )!;
  const checklistPath = `/mobility-checklists/${checklist.id}/decide`;
  const accepted = await write(checklistPath, { decision: "accepted" });
  expect(accepted.status).toBe(200);
  expect((await accepted.json()).items).toEqual(checklist.items);
  expect((await write(checklistPath, { decision: "dismissed" })).status).toBe(409);
  expect(JSON.stringify(mockDb.auditEvents)).not.toContain("No matching course");
});

it.each(["teacher", "learner", "guardian"] as const)(
  "denies %s on every mobility write",
  async (role) => {
    for (const path of [
      "/exchange-agreements",
      "/exchange-enrolments",
      "/exchange-enrolments/unknown/status",
      "/credit-transfers/unknown/decide",
      "/mobility-checklists/unknown/decide",
    ]) {
      expect((await write(path, {}, "POST", role)).status).toBe(403);
    }
    expect((await write("/exchange-agreements/unknown", {}, "PATCH", role)).status).toBe(403);
  },
);
