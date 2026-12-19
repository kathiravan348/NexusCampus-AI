import { AlumnusSchema, AlumniEventSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, roleId } from "../fixtures";
import { server } from "../node";

const nb = TENANT.northbridge;
function write(
  path: string,
  body: unknown,
  method = "POST",
  key = crypto.randomUUID(),
  role: "admin" | "teacher" = "admin",
) {
  const user = mockDb.roleAssignments.find(
    (row) => row.tenantId === nb && row.roleId === roleId(nb, role),
  )!;
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: nb,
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

const profile = {
  personId: null,
  learnerId: null,
  name: "Private Sample Name",
  graduationYear: 2020,
  programmeId: null,
  email: "private@example.com",
  phone: "+12025550123",
  city: null,
  country: null,
  employer: null,
};

describe("M70 alumni writes", () => {
  it("creates once, manages consent and prevents terminal status changes", async () => {
    const learner = mockDb.learners.find(
      (row) => row.tenantId === nb && !mockDb.alumni.some((a) => a.learnerId === row.id),
    )!;
    const body = { ...profile, learnerId: learner.id };
    const before = mockDb.auditEvents.length;
    const key = crypto.randomUUID();
    const first = await write("/alumni", body, "POST", key);
    expect(first.status).toBe(201);
    const row = AlumnusSchema.parse(await first.json());
    expect(row).toMatchObject({ consentToContact: false, consentAt: null, status: "active" });
    const replay = await write("/alumni", body, "POST", key);
    expect(await replay.json()).toEqual(row);
    expect(mockDb.auditEvents).toHaveLength(before + 1);
    expect(mockDb.alumni.filter((a) => a.id === row.id)).toHaveLength(1);
    expect((await write("/alumni", body)).status).toBe(409);
    const path = `/alumni/${row.id}`;
    expect((await write(path, { city: "Sample City" }, "PATCH")).status).toBe(200);
    expect((await write(`${path}/consent`, { consentToContact: true })).status).toBe(200);
    expect((await write(`${path}/status`, { status: "unsubscribed" })).status).toBe(200);
    expect((await write(`${path}/consent`, { consentToContact: true })).status).toBe(409);
    expect((await write(`${path}/status`, { status: "active" })).status).toBe(200);
    expect((await write(`${path}/consent`, { consentToContact: true })).status).toBe(200);
    const deceased = await write(`${path}/status`, { status: "deceased" });
    expect(AlumnusSchema.parse(await deceased.json())).toMatchObject({
      status: "deceased",
      consentToContact: false,
      consentAt: null,
    });
    expect((await write(`${path}/status`, { status: "active" })).status).toBe(409);
    const invalid = await write(path, { email: "private-invalid-email" }, "PATCH");
    expect(invalid.status).toBe(422);
    const serialized = JSON.stringify(mockDb.auditEvents.slice(before)) + (await invalid.text());
    for (const value of [profile.name, profile.email, profile.phone, "private-invalid-email"])
      expect(serialized).not.toContain(value);
  });

  it("enforces event transitions and tenant and permission boundaries", async () => {
    const event = {
      title: "Reunion",
      mode: "online",
      startsAt: "2025-01-01T10:00:00Z",
      endsAt: "2025-01-01T11:00:00Z",
      venue: null,
      capacity: null,
    };
    const added = await write("/alumni-events", event);
    expect(added.status).toBe(201);
    const row = AlumniEventSchema.parse(await added.json());
    const path = `/alumni-events/${row.id}`;
    expect((await write(path, { capacity: 20 }, "PATCH")).status).toBe(200);
    expect((await write(`${path}/status`, { status: "published" })).status).toBe(200);
    expect((await write(`${path}/status`, { status: "completed" })).status).toBe(200);
    expect((await write(path, { title: "Updated" }, "PATCH")).status).toBe(409);
    const other = mockDb.alumni.find((a) => a.tenantId !== nb)!;
    expect((await write(`/alumni/${other.id}`, { name: "Sample" }, "PATCH")).status).toBe(404);
    expect((await write("/alumni", profile, "POST", crypto.randomUUID(), "teacher")).status).toBe(
      403,
    );
  });
});
