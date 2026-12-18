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
