import { FileLinkSchema, HealthFileSchema, HealthFileUploadSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER, roleId } from "../fixtures";
import { server } from "../node";
import { sha256Hex } from "./m61-file-store";

const bytes = new TextEncoder().encode("%PDF-private-file-bytes");
const secret = "Private allergen";
const rv = TENANT.riverside;
const audit = () => mockDb.auditEvents.filter((event) => event.moduleId === "M61");
const request = (
  path: string,
  body?: unknown,
  key: string = crypto.randomUUID(),
  userId: string = USER.rvHelen,
  tenantId: string = rv,
  method = body === undefined ? "GET" : "POST",
) =>
  fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: userId,
      "Idempotency-Key": key,
      "Content-Type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

function assertNoClinicalText(value: unknown) {
  const text = JSON.stringify(value);
  for (const privateValue of [secret, "%PDF-private-file-bytes", "t/", "Private vaccine"]) {
    expect(text).not.toContain(privateValue);
  }
}

async function read(response: Response, status: number) {
  expect(response.status).toBe(status);
  const body: unknown = await response.json();
  if (status >= 400) assertNoClinicalText(body);
  else expect(JSON.stringify(body)).not.toContain("t/");
  return body;
}

async function input() {
  return {
    purpose: "allergy_plan",
    learnerId: LEARNER.rvLeo,
    contentType: "application/pdf",
    sizeBytes: bytes.length,
    sha256: await sha256Hex(bytes),
  };
}

async function initiate(overrides: Record<string, unknown> = {}) {
  return HealthFileUploadSchema.parse(
    await read(await request("/health-files/uploads", { ...(await input()), ...overrides }), 201),
  );
}

function upload(url: string, contentType = "application/pdf") {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: contentType }));
  return fetch(url, { method: "POST", body: form });
}

const complete = (id: string) => request(`/health-files/${id}/complete`, {});
const link = (id: string) => request(`/health-files/${id}/file`);
const allergy = {
  learnerId: LEARNER.rvLeo,
  allergen: secret,
  allergenTags: ["peanuts"],
  severity: "anaphylaxis",
  reaction: null,
};

let spies: ReturnType<typeof consoleSpies>;
function consoleSpies() {
  return (["debug", "info", "log", "warn", "error"] as const).map((level) =>
    vi.spyOn(console, level),
  );
}
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => {
  spies = consoleSpies();
});
afterEach(() => {
  try {
    for (const event of audit()) assertNoClinicalText(event);
    for (const spy of spies) assertNoClinicalText(spy.mock.calls);
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetMockDb();
    server.resetHandlers();
  }
});
afterAll(() => server.close());

it("replays initiation, completes once, attaches a plan, and expires signed links", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const body = await input();
  const initial = HealthFileUploadSchema.parse(
    await read(await request("/health-files/uploads", body, "same"), 201),
  );
  expect(await read(await request("/health-files/uploads", body, "same"), 201)).toEqual(initial);
  await read(await request("/health-files/uploads", { ...body, sizeBytes: 1 }, "same"), 409);
  expect(audit()).toHaveLength(1);
  await read(await complete(initial.fileId), 409);
  await read(await link(initial.fileId), 404);
  expect((await upload(initial.upload.url)).status).toBe(204);
  const row = HealthFileSchema.parse(await read(await complete(initial.fileId), 200));
  expect(await read(await complete(initial.fileId), 200)).toEqual(row);
  expect(audit()).toHaveLength(2);
  expect((await upload(initial.upload.url)).status).toBe(403);
  await read(await request("/allergies", { ...allergy, emergencyPlanFileId: row.id }), 201);
  const signed = FileLinkSchema.parse(await read(await link(row.id), 200));
  expect(new Uint8Array(await (await fetch(signed.url)).arrayBuffer())).toEqual(bytes);
  vi.setSystemTime(Date.now() + 5 * 60_000);
  expect((await fetch(signed.url)).status).toBe(403);
  const expiring = await initiate();
  vi.setSystemTime(Date.now() + 15 * 60_000);
  expect((await upload(expiring.upload.url)).status).toBe(403);
});

it("rejects mismatched bytes, learner, purpose and unknown file ids", async () => {
  for (const [override, field] of [
    [{ sha256: "a".repeat(64) }, "sha256"],
    [{ sizeBytes: 1 }, "sizeBytes"],
    [{ contentType: "image/png" }, "contentType"],
  ] as const) {
    const initial = await initiate(override);
    expect((await upload(initial.upload.url)).status).toBe(204);
    expect(await read(await complete(initial.fileId), 422)).toMatchObject({
      error: { details: expect.arrayContaining([expect.objectContaining({ path: field })]) },
    });
    await read(await complete(initial.fileId), 409);
  }
  for (const override of [{ learnerId: LEARNER.rvOliver }, { purpose: "immunisation_evidence" }]) {
    const initial = await initiate(override);
    expect((await upload(initial.upload.url)).status).toBe(204);
    await read(await complete(initial.fileId), 200);
    await read(
      await request("/allergies", { ...allergy, emergencyPlanFileId: initial.fileId }),
      422,
    );
  }
  const initial = await initiate();
  expect((await upload(initial.upload.url)).status).toBe(204);
  await read(await complete(initial.fileId), 200);
  await read(
    await request(
      `/health-files/${initial.fileId}/file`,
      undefined,
      undefined,
      USER.lsPriya,
      TENANT.littleSteps,
    ),
    404,
  );
});

it("denies unrelated roles and disabled modules", async () => {
  const initial = await initiate();
  for (const user of [USER.rvTom, USER.rvGrace]) {
    await read(await request("/health-files/uploads", {}, undefined, user), 403);
    await read(await request(`/health-files/${initial.fileId}/complete`, {}, undefined, user), 403);
    await read(
      await request(`/health-files/${initial.fileId}/file`, undefined, undefined, user),
      403,
    );
  }
  const admin = mockDb.roles.find((row) => row.id === roleId(rv, "admin"))!;
  for (const role of mockDb.roles.filter((row) => row.tenantId === rv)) {
    role.permissions = role.permissions.filter((p) => !p.startsWith("m61."));
  }
  admin.permissions.push("m61.medication.administer");
  await read(await request("/health-files/uploads", {}), 403);
  await read(await complete(initial.fileId), 403);
  await read(await link(initial.fileId), 403);
  mockDb.entitlements = mockDb.entitlements.filter(
    (row) => row.tenantId !== rv || row.moduleId !== "M61",
  );
  await read(await request("/health-files/uploads", {}), 403);
});

it("requires the row permission after attachment and record permission before attachment", async () => {
  const initial = await initiate();
  expect((await upload(initial.upload.url)).status).toBe(204);
  const row = HealthFileSchema.parse(await read(await complete(initial.fileId), 200));
  const roles = mockDb.roles.filter((role) => role.tenantId === rv);
  for (const role of roles) {
    role.permissions = role.permissions.filter((permission) => permission !== "m61.health.read");
  }
  await read(await link(row.id), 200);
  await read(await request("/allergies", { ...allergy, emergencyPlanFileId: row.id }), 201);
  await read(await link(row.id), 403);

  const unlinked = await initiate({ purpose: "immunisation_evidence" });
  expect((await upload(unlinked.upload.url)).status).toBe(204);
  await read(await complete(unlinked.fileId), 200);
  for (const role of roles) {
    role.permissions = role.permissions.filter((permission) => permission !== "m61.health.record");
  }
  mockDb.roles.find((role) => role.id === roleId(rv, "admin"))!.permissions.push("m61.health.read");
  await read(await link(row.id), 200);
  await read(await link(unlinked.fileId), 403);
});

it("requires completed learner consent, creates an order, and ends its dose window", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-21T12:00:00Z"));
  const consent = await initiate({ purpose: "medication_consent" });
  const body = {
    learnerId: LEARNER.rvLeo,
    name: "Private medicine",
    dose: "Private dose",
    route: "oral",
    schedule: "daily",
    instructions: "Private instructions",
    startsOn: "2026-10-21",
    endsOn: null,
    consentFileId: consent.fileId,
    storedAt: "Private cabinet",
  };
  await read(await request("/medication-orders", body), 422);
  expect((await upload(consent.upload.url)).status).toBe(204);
  await read(await complete(consent.fileId), 200);
  await read(await request("/medication-orders", { ...body, learnerId: LEARNER.rvOliver }), 422);
  const otherLearner = mockDb.learners.find((learner) => learner.tenantId !== rv)!;
  await read(await request("/medication-orders", { ...body, learnerId: otherLearner.id }), 404);
  await read(await request("/medication-orders", { ...body, consentFileId: "missing" }), 422);
  await read(await request("/medication-orders", { ...body, startsOn: "2026-10-13" }), 422);
  const response = await request("/medication-orders", body, "create-order");
  expect(response.status).toBe(201);
  await read(await request("/medication-orders", body, "create-order"), 201);
  await read(
    await request("/medication-orders", { ...body, dose: "Changed" }, "create-order"),
    409,
  );
  const row = mockDb.medicationOrders.find((order) => order.consentFileId === consent.fileId)!;
  expect(row).toMatchObject(body);
  const end = `/medication-orders/${row.id}/end`;
  await read(
    await request(end, { endsOn: "2026-10-21" }, undefined, USER.lsPriya, TENANT.littleSteps),
    404,
  );
  await read(await request(end, { endsOn: "2026-10-21" }), 200);
  await read(await request(end, { endsOn: "2026-10-22" }), 422);
  const dose = {
    orderId: row.id,
    outcome: "given",
    note: null,
    deviceId: null,
  };
  await read(
    await request("/medication-administrations", {
      ...dose,
      clientId: crypto.randomUUID(),
      givenAt: "2026-10-21T12:00:00Z",
    }),
    201,
  );
  await read(
    await request("/medication-administrations", {
      ...dose,
      clientId: crypto.randomUUID(),
      givenAt: "2026-10-22T12:00:00Z",
    }),
    422,
  );
  vi.setSystemTime(new Date("2026-10-22T12:00:00Z"));
  await read(await request(end, { endsOn: "2026-10-22" }), 409);
  for (const field of [body.name, body.dose, body.instructions, body.storedAt]) {
    expect(JSON.stringify(audit())).not.toContain(field);
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(field);
  }
});
