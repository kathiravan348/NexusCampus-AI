import {
  CreditTransferSchema,
  FileLinkSchema,
  InternationalFileSchema,
  InternationalFileUploadSchema,
  VisaRecordSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, roleId } from "../fixtures";
import { server } from "../node";
import { sha256Hex } from "./m69-file-store";

const tenant = TENANT.northbridge;
const bytes = new TextEncoder().encode("%PDF-private-file-bytes");
const audit = () => mockDb.auditEvents.filter((event) => event.moduleId === "M69");
const profile = () => mockDb.internationalProfiles.find((row) => row.tenantId === tenant)!;
const secretInstitution = "Private institution";
const secretCourse = "Private course";
const checksum = "a".repeat(64);
let actualHash: string;

function request(
  path: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
  role: "admin" | "teacher" | "guardian" | "learner" = "admin",
  key: string = crypto.randomUUID(),
  tenantId: string = tenant,
) {
  const user = mockDb.roleAssignments.find(
    (row) => row.tenantId === tenantId && row.roleId === roleId(tenantId, role),
  )!;
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: user.userId,
      "Idempotency-Key": key,
      "Content-Type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function privateText(value: unknown) {
  const text = JSON.stringify(value);
  for (const secret of [
    secretInstitution,
    secretCourse,
    checksum,
    actualHash,
    "%PDF-private-file-bytes",
    "ZX98",
    "t/",
  ])
    expect(text).not.toContain(secret);
}

async function read(response: Response, status: number) {
  expect(response.status).toBe(status);
  const body: unknown = await response.json();
  if (status >= 400) privateText(body);
  else expect(JSON.stringify(body)).not.toContain("t/");
  return body;
}

async function uploadInput(overrides = {}) {
  return {
    purpose: "passport",
    learnerId: profile().learnerId,
    contentType: "application/pdf",
    sizeBytes: bytes.length,
    sha256: await sha256Hex(bytes),
    ...overrides,
  };
}

async function initiate(overrides = {}) {
  return InternationalFileUploadSchema.parse(
    await read(await request("/international-files/uploads", await uploadInput(overrides)), 201),
  );
}

function upload(url: string, contentType = "application/pdf") {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: contentType }));
  return fetch(url, { method: "POST", body: form });
}

const complete = (id: string) => request(`/international-files/${id}/complete`, {});
const link = (id: string) => request(`/international-files/${id}/file`);
const patchProfile = (ids: string[]) =>
  request(`/international-profiles/${profile().id}`, { passportFileIds: ids }, "PATCH");

async function finished(overrides = {}) {
  const initial = await initiate(overrides);
  expect((await upload(initial.upload.url)).status).toBe(204);
  return InternationalFileSchema.parse(await read(await complete(initial.fileId), 200));
}

function transfer(evidenceFileIds: string[]) {
  return {
    learnerId: profile().learnerId,
    exchangeEnrolmentId: null,
    externalInstitution: secretInstitution,
    externalCourse: secretCourse,
    externalCredits: 4,
    mappedCourseId: null,
    evidenceFileIds,
  };
}

let spies: ReturnType<typeof consoleSpies>;
function consoleSpies() {
  return (["debug", "info", "log", "warn", "error"] as const).map((level) =>
    vi.spyOn(console, level),
  );
}
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(async () => {
  actualHash = await sha256Hex(bytes);
  spies = consoleSpies();
});
afterEach(() => {
  try {
    for (const event of audit()) privateText(event);
    for (const spy of spies) privateText(spy.mock.calls);
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetMockDb();
    server.resetHandlers();
  }
});
afterAll(() => server.close());

it("replays uploads, attaches a passport, and expires signed links", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const before = audit().length;
  const body = await uploadInput();
  const initial = InternationalFileUploadSchema.parse(
    await read(await request("/international-files/uploads", body, "POST", "admin", "same"), 201),
  );
  expect(
    await read(await request("/international-files/uploads", body, "POST", "admin", "same"), 201),
  ).toEqual(initial);
  const different = { ...body, sizeBytes: 1 };
  await read(
    await request("/international-files/uploads", different, "POST", "admin", "same"),
    409,
  );
  expect(audit()).toHaveLength(before + 1);
  await read(await complete(initial.fileId), 409);
  await read(await link(initial.fileId), 404);
  expect((await upload(initial.upload.url)).status).toBe(204);
  const row = InternationalFileSchema.parse(await read(await complete(initial.fileId), 200));
  expect(await read(await complete(initial.fileId), 200)).toEqual(row);
  expect(audit()).toHaveLength(before + 2);
  await read(await patchProfile([row.id]), 200);
  await read(await patchProfile([row.id]), 200);
  const twice = await finished();
  await read(await patchProfile([row.id, twice.id, twice.id]), 422);
  const signed = FileLinkSchema.parse(await read(await link(row.id), 200));
  expect(new Uint8Array(await (await fetch(signed.url)).arrayBuffer())).toEqual(bytes);
  vi.setSystemTime(Date.now() + 5 * 60_000);
  expect((await fetch(signed.url)).status).toBe(403);
  const expiring = await initiate();
  vi.setSystemTime(Date.now() + 15 * 60_000);
  expect((await upload(expiring.upload.url)).status).toBe(403);
});

it("attaches a visa and requests and approves a transfer with two evidence files", async () => {
  const visa = await finished({ purpose: "visa" });
  const created = VisaRecordSchema.parse(
    await read(
      await request("/visa-records", {
        learnerId: profile().learnerId,
        country: "IN",
        kind: "student",
        status: "planned",
        referenceLast4: null,
        issuedOn: null,
        expiresOn: null,
        conditions: null,
      }),
      201,
    ),
  );
  await read(await request(`/visa-records/${created.id}`, { fileIds: [visa.id] }, "PATCH"), 200);
  const first = await finished({ purpose: "transfer_evidence" });
  const second = await finished({ purpose: "transfer_evidence" });
  const body = transfer([first.id, second.id]);
  const row = CreditTransferSchema.parse(
    await read(await request("/credit-transfers", body, "POST", "admin", "same"), 201),
  );
  expect(row.status).toBe("requested");
  expect(
    await read(await request("/credit-transfers", body, "POST", "admin", "same"), 201),
  ).toEqual(row);
  await read(await request("/credit-transfers", body), 422);
  const approved = CreditTransferSchema.parse(
    await read(
      await request(`/credit-transfers/${row.id}/decide`, {
        decision: "approved",
        grantedCredits: 4,
        mappedCourseId: null,
      }),
      200,
    ),
  );
  expect(approved.status).toBe("approved");
});

it("rejects wrong bytes, tenant, learner and purpose", async () => {
  for (const [override, field] of [
    [{ sha256: checksum }, "sha256"],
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
  const other = mockDb.learners.find(
    (row) => row.tenantId === tenant && row.id !== profile().learnerId,
  )!;
  const wrong = await finished({ learnerId: other.id });
  await read(await patchProfile([wrong.id]), 422);
  const visa = await finished({ purpose: "visa" });
  await read(await patchProfile([visa.id]), 422);
  await read(
    await request(
      `/international-files/${visa.id}/file`,
      undefined,
      "GET",
      "admin",
      undefined,
      TENANT.riverside,
    ),
    404,
  );
  await read(
    await request(
      `/international-files/${visa.id}/complete`,
      {},
      "POST",
      "admin",
      undefined,
      TENANT.riverside,
    ),
    404,
  );
  const fixtureId = mockDb.internationalProfiles.find(
    (row) => row.tenantId === tenant && row.passportFileIds.length > 0,
  )!.passportFileIds[0]!;
  await read(await link(fixtureId), 404);
});

it("denies unrelated roles and disabled modules on every route", async () => {
  const initial = await initiate();
  const paths = [
    ["/international-files/uploads", {}, "POST"],
    [`/international-files/${initial.fileId}/complete`, {}, "POST"],
    [`/international-files/${initial.fileId}/file`, undefined, "GET"],
    ["/credit-transfers", {}, "POST"],
  ] as const;
  for (const role of ["teacher", "guardian", "learner"] as const)
    for (const [path, body, method] of paths)
      await read(await request(path, body, method, role), 403);
  mockDb.entitlements = mockDb.entitlements.filter(
    (row) => row.tenantId !== tenant || row.moduleId !== "M69",
  );
  for (const [path, body, method] of paths) await read(await request(path, body, method), 403);
});

it("checks link permission according to whether a file is attached", async () => {
  const passport = await finished();
  const unattached = await finished();
  const roles = mockDb.roles.filter((role) => role.tenantId === tenant);
  for (const role of roles)
    role.permissions = role.permissions.filter(
      (permission) => permission !== "m69.international.read",
    );
  await read(await link(passport.id), 200);
  await read(await patchProfile([passport.id]), 200);
  await read(await link(passport.id), 403);
  for (const role of roles)
    role.permissions = role.permissions.filter(
      (permission) => permission !== "m69.international.manage",
    );
  mockDb.roles
    .find((role) => role.id === roleId(tenant, "admin"))!
    .permissions.push("m69.international.read");
  await read(await link(passport.id), 200);
  await read(await link(unattached.id), 403);
});
