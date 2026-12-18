import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, roleId } from "../fixtures";
import { server } from "../node";
import { sha256Hex } from "./m67-file-store";

const tenant = TENANT.northbridge;
const learner = () => {
  const row = mockDb.learners.find((r) => r.id === LEARNER.nbJordan)!;
  return mockDb.users.find((u) => u.tenantId === tenant && u.personId === row.personId)!.id;
};
const role = (name: "admin" | "teacher" | "guardian") =>
  mockDb.roleAssignments.find((r) => r.tenantId === tenant && r.roleId === roleId(tenant, name))!
    .userId;
function api(
  path: string,
  user: string,
  body?: unknown,
  key = crypto.randomUUID(),
  tenantId: string = tenant,
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const bytes = new TextEncoder().encode("%PDF-demo");
async function input() {
  return {
    kind: "resume",
    applicationId: null,
    contentType: "application/pdf",
    sizeBytes: bytes.length,
    sha256: await sha256Hex(bytes),
  };
}
async function store(url: string) {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "application/pdf" }));
  return fetch(url, { method: "POST", body: form });
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

it("verifies uploads, replays and limits signed links", async () => {
  const user = learner();
  const data = await input();
  const key = crypto.randomUUID();
  const count = mockDb.auditEvents.length;
  const start = await api("/placement-files/uploads", user, data, key);
  expect(start.status).toBe(201);
  const result = await start.json();
  expect(await (await api("/placement-files/uploads", user, data, key)).json()).toEqual(result);
  expect(mockDb.auditEvents.length).toBe(count + 1);
  expect((await api("/placement-files/uploads", user, { ...data, sizeBytes: 3 }, key)).status).toBe(
    409,
  );
  const path = `/placement-files/${result.fileId}`;
  expect((await api(path + "/complete", user, {})).status).toBe(409);
  expect((await store(result.upload.url)).status).toBe(204);
  const complete = await api(path + "/complete", user, {});
  expect(complete.status).toBe(200);
  expect(await complete.text()).not.toContain("t/");
  expect((await api(path + "/complete", role("admin"), {})).status).toBe(404);
  expect((await api(path + "/file", role("admin"))).status).toBe(200);
  const otherTenant = TENANT.riverside;
  const otherAdmin = mockDb.roleAssignments.find(
    (row) => row.tenantId === otherTenant && row.roleId === roleId(otherTenant, "admin"),
  )!.userId;
  expect(
    (await api(path + "/file", otherAdmin, undefined, crypto.randomUUID(), otherTenant)).status,
  ).toBe(404);
  const link = await (await api(path + "/file", user)).json();
  expect((await fetch(link.url)).status).toBe(200);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse(link.expiresAt));
  expect((await fetch(link.url)).status).toBe(403);
  expect(JSON.stringify(mockDb.auditEvents.slice(count))).not.toContain(data.sha256);
});

it("rejects wrong digests and unauthorized uploaders", async () => {
  const data = { ...(await input()), sha256: "a".repeat(64) };
  const user = learner();
  for (const name of ["teacher", "guardian"] as const)
    expect((await api("/placement-files/uploads", role(name), data)).status).toBe(403);
  const disabledTenant = TENANT.littleSteps;
  const disabledAdmin = mockDb.roleAssignments.find(
    (row) => row.tenantId === disabledTenant && row.roleId === roleId(disabledTenant, "admin"),
  )!.userId;
  expect(
    (
      await api(
        "/placement-files/uploads",
        disabledAdmin,
        data,
        crypto.randomUUID(),
        disabledTenant,
      )
    ).status,
  ).toBe(403);
  const result = await (await api("/placement-files/uploads", user, data)).json();
  for (const name of ["teacher", "guardian"] as const)
    expect((await api(`/placement-files/${result.fileId}/complete`, role(name), {})).status).toBe(
      403,
    );
  expect((await store(result.upload.url)).status).toBe(204);
  const response = await api(`/placement-files/${result.fileId}/complete`, user, {});
  expect(response.status).toBe(422);
  const error = await response.text();
  expect(error).toContain("sha256");
  expect(error).not.toContain(data.sha256);
});
it("restricts offer letters to their selected application and learner", async () => {
  const user = learner();
  const manager = role("admin");
  const application = mockDb.placementApplications.find(
    (row) => row.tenantId === tenant && row.learnerId === LEARNER.nbJordan,
  )!;
  const other = mockDb.placementApplications.find(
    (row) => row.tenantId === tenant && row.learnerId !== application.learnerId,
  )!;
  const data = { ...(await input()), kind: "offer_letter", applicationId: application.id };
  application.status = "applied";
  expect((await api("/placement-files/uploads", manager, data)).status).toBe(422);
  application.status = "selected";
  other.status = "selected";
  mockDb.placementOffers = mockDb.placementOffers.filter(
    (row) => row.applicationId !== application.id && row.applicationId !== other.id,
  );
  const start = await api("/placement-files/uploads", manager, data);
  expect(start.status).toBe(201);
  const result = await start.json();
  expect((await store(result.upload.url)).status).toBe(204);
  const path = `/placement-files/${result.fileId}`;
  expect((await api(path + "/complete", user, {})).status).toBe(404);
  expect((await api(path + "/complete", manager, {})).status).toBe(200);
  for (const viewer of [user, manager])
    expect((await api(path + "/file", viewer)).status).toBe(200);
  const otherStart = await api("/placement-files/uploads", manager, {
    ...data,
    applicationId: other.id,
  });
  expect(otherStart.status).toBe(201);
  const otherFile = await otherStart.json();
  expect((await store(otherFile.upload.url)).status).toBe(204);
  expect((await api(`/placement-files/${otherFile.fileId}/complete`, manager, {})).status).toBe(
    200,
  );
  expect((await api(`/placement-files/${otherFile.fileId}/file`, user)).status).toBe(404);
  const offer = {
    applicationId: application.id,
    role: "Engineer",
    ctcAnnual: 12345678,
    currency: "INR",
    joiningOn: null,
    offerLetterFileId: result.fileId,
  };
  expect(
    (await api("/placement-offers", manager, { ...offer, applicationId: other.id })).status,
  ).toBe(422);
  const response = await api("/placement-offers", manager, offer);
  expect(response.status).toBe(201);
  const created = await response.json();
  expect((await api(`/placement-offers/${created.id}/revoke`, manager, {})).status).toBe(200);
  expect((await api("/placement-offers", manager, offer)).status).toBe(422);
  expect(JSON.stringify(mockDb.auditEvents)).not.toContain("12345678");
});
