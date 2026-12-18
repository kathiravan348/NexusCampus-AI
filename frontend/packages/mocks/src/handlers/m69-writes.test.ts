import { InternationalFileUploadSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, roleId } from "../fixtures";
import { server } from "../node";
import { sha256Hex } from "./m69-file-store";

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

it("adds a profile once, validates tails and supports dropping file ids", async () => {
  const learner = mockDb.learners.find(
    (l) => l.tenantId === tenant && !mockDb.internationalProfiles.some((p) => p.learnerId === l.id),
  )!;
  const body = {
    learnerId: learner.id,
    nationality: "GB",
    secondNationality: null,
    passportLast4: "AB12",
    passportExpiresOn: "2031-01-01",
    sponsor: "self",
    arrivalOn: null,
  };
  const before = mockDb.auditEvents.length;
  const response = await write("/international-profiles", body, "POST", "admin", "once");
  expect(response.status).toBe(201);
  const created = await response.json();
  expect(
    await (await write("/international-profiles", body, "POST", "admin", "once")).json(),
  ).toEqual(created);
  expect(mockDb.auditEvents).toHaveLength(before + 1);
  expect((await write("/international-profiles", body)).status).toBe(409);
  const invalid = await write("/international-profiles", { ...body, passportLast4: "123456789" });
  expect(invalid.status).toBe(422);
  expect(await invalid.text()).not.toContain("123456789");
  const old = mockDb.internationalProfiles.find(
    (p) => p.tenantId === tenant && p.passportFileIds.length > 0,
  )!;
  expect(
    (await write(`/international-profiles/${old.id}`, { passportFileIds: ["unknown"] }, "PATCH"))
      .status,
  ).toBe(422);
  expect(
    (await write(`/international-profiles/${old.id}`, { passportFileIds: [] }, "PATCH")).status,
  ).toBe(200);
  expect(JSON.stringify(mockDb.auditEvents.slice(before))).not.toContain(learner.id);
  expect(JSON.stringify(mockDb.auditEvents.slice(before))).not.toContain("AB12");
});

it("moves visas through valid states and validates dates", async () => {
  const profile = mockDb.internationalProfiles.find((p) => p.tenantId === tenant)!;
  const body = {
    learnerId: profile.learnerId,
    country: "IN",
    kind: "student",
    referenceLast4: "XY99",
    status: "planned",
    issuedOn: null,
    expiresOn: null,
    conditions: null,
  };
  const response = await write("/visa-records", body);
  expect(response.status).toBe(201);
  const row = await response.json();
  const path = `/visa-records/${row.id}`;
  expect((await write(path, { status: "applied" }, "PATCH")).status).toBe(200);
  expect((await write(path, { status: "granted" }, "PATCH")).status).toBe(422);
  expect(
    (
      await write(
        path,
        { status: "granted", issuedOn: "2026-01-01", expiresOn: "2027-01-01" },
        "PATCH",
      )
    ).status,
  ).toBe(200);
  const refused = await write("/visa-records", { ...body, status: "refused" });
  expect(refused.status).toBe(201);
  expect(
    (await write(`/visa-records/${(await refused.json()).id}`, { status: "granted" }, "PATCH"))
      .status,
  ).toBe(409);
});
it.each(["teacher", "learner", "guardian"] as const)(
  "denies %s on every profile and visa write",
  async (role) => {
    for (const path of ["/international-profiles", "/visa-records"]) {
      expect((await write(path, {}, "POST", role)).status).toBe(403);
      expect((await write(path + "/unknown", {}, "PATCH", role)).status).toBe(403);
    }
  },
);
it("scopes ids to the tenant", async () => {
  const other = mockDb.internationalProfiles.find((p) => p.tenantId !== tenant)!;
  expect(
    (await write(`/international-profiles/${other.id}`, { passportFileIds: [] }, "PATCH")).status,
  ).toBe(404);
});

it("rejects writes without entitlement", async () => {
  const response = await write(
    "/international-profiles",
    {},
    "POST",
    "admin",
    "disabled",
    TENANT.littleSteps,
  );
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
});

it("rejects a simultaneous attachment of one visa scan to two rows", async () => {
  const profile = mockDb.internationalProfiles.find((p) => p.tenantId === tenant)!;
  const bytes = new TextEncoder().encode("%PDF-private");
  const initiated = await write("/international-files/uploads", {
    learnerId: profile.learnerId,
    purpose: "visa",
    contentType: "application/pdf",
    sizeBytes: bytes.length,
    sha256: await sha256Hex(bytes),
  });
  expect(initiated.status).toBe(201);
  const { fileId, upload } = InternationalFileUploadSchema.parse(await initiated.json());
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "application/pdf" }));
  expect((await fetch(upload.url, { method: "POST", body: form })).status).toBe(204);
  expect((await write(`/international-files/${fileId}/complete`, {})).status).toBe(200);
  const body = {
    learnerId: profile.learnerId,
    country: "GB",
    kind: "student",
    status: "planned",
    referenceLast4: "ZX98",
    issuedOn: null,
    expiresOn: null,
    conditions: null,
  };
  const first = await write("/visa-records", body);
  const second = await write("/visa-records", body);
  expect(first.status).toBe(201);
  expect(second.status).toBe(201);
  const results = await Promise.all([
    write(`/visa-records/${(await first.json()).id}`, { fileIds: [fileId] }, "PATCH"),
    write(`/visa-records/${(await second.json()).id}`, { fileIds: [fileId] }, "PATCH"),
  ]);
  expect(results.map((response) => response.status).sort()).toEqual([200, 422]);
  expect(JSON.stringify(mockDb.auditEvents)).not.toContain("ZX98");
});
