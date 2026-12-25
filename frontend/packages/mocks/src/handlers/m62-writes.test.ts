import { BehaviourPointSchema, CounsellingSessionSchema, pageSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER, roleId } from "../fixtures";
import { server } from "../node";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.restoreAllMocks();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

function request(
  path: string,
  user: string,
  body?: unknown,
  method = "POST",
  key = crypto.randomUUID(),
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const point = {
  learnerId: LEARNER.rvElla,
  kind: "positive",
  category: "Helping",
  points: 5,
  awardedAt: "2026-10-01T00:00:00Z",
  note: null,
  deviceId: null,
  clientId: "5f607182-93a4-4ebf-80d1-4c5d6e7f8091",
};

it("awards once and restricts a teacher to their own points", async () => {
  const before = mockDb.auditEvents.length;
  const response = await request("/behaviour-points", USER.rvTom, point);
  expect(response.status).toBe(201);
  const row = BehaviourPointSchema.parse(await response.json());
  expect((await request("/behaviour-points", USER.rvTom, point)).status).toBe(200);
  expect(mockDb.auditEvents.slice(before)).toHaveLength(1);
  expect((await request("/behaviour-points", USER.rvHelen, point)).status).toBe(409);
  const read = await request("/behaviour-points", USER.rvTom, undefined, "GET");
  expect(read.status).toBe(200);
  const page = pageSchema(BehaviourPointSchema).parse(await read.json());
  expect(page.items).toContainEqual(row);
  expect(
    page.items.every(
      (item: { awardedByStaffProfileId: string }) =>
        item.awardedByStaffProfileId === row.awardedByStaffProfileId,
    ),
  ).toBe(true);
  expect((await request("/behaviour-points", USER.rvTom, { ...point, points: -1 })).status).toBe(
    422,
  );
});

it("requires high incident notice and replays an authorized report without another audit", async () => {
  const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
  const input = {
    learnerIds: [LEARNER.rvElla],
    occurredAt: point.awardedAt,
    place: "Private place",
    severity: "high",
    narrative: "Private narrative",
    actionTaken: null,
    guardianNotifiedAt: null,
  };
  const invalid = await request("/behaviour-incidents", USER.rvHelen, input);
  expect(invalid.status).toBe(422);
  expect(await invalid.text()).not.toContain(input.narrative);
  const key = crypto.randomUUID();
  const body = { ...input, guardianNotifiedAt: point.awardedAt };
  const before = mockDb.auditEvents.length;
  expect((await request("/behaviour-incidents", USER.rvHelen, body, "POST", key)).status).toBe(201);
  expect((await request("/behaviour-incidents", USER.rvHelen, body, "POST", key)).status).toBe(200);
  const events = mockDb.auditEvents.slice(before);
  expect(events).toHaveLength(1);
  expect(JSON.stringify(events)).not.toContain(input.narrative);
  expect(JSON.stringify(events)).not.toContain(input.place);
  for (const log of logs) {
    expect(JSON.stringify(log.mock.calls)).not.toContain(input.narrative);
    expect(JSON.stringify(log.mock.calls)).not.toContain(input.place);
    log.mockRestore();
  }
});

it("allows only the session's counsellor to edit it", async () => {
  const input = {
    learnerId: LEARNER.rvElla,
    startsAt: point.awardedAt,
    durationMinutes: 30,
    mode: "phone",
    notes: "Private notes",
    followUpOn: null,
  };
  const response = await request("/counselling-sessions", USER.rvHelen, input);
  expect(response.status).toBe(201);
  const row = CounsellingSessionSchema.parse(await response.json());
  const path = `/counselling-sessions/${row.id}`;
  expect(
    (await request(path, USER.rvHelen, { notes: null, followUpOn: null }, "PATCH")).status,
  ).toBe(200);
  mockDb.roles
    .find((role) => role.id === roleId(TENANT.riverside, "teacher"))!
    .permissions.push("m62.counselling.manage");
  expect((await request(path, USER.rvTom, { notes: null, followUpOn: null }, "PATCH")).status).toBe(
    403,
  );
});

it("denies guardians and learners on point, incident and session writes", async () => {
  for (const user of [USER.rvGrace, USER.rvOliver]) {
    for (const path of ["/behaviour-points", "/behaviour-incidents", "/counselling-sessions"]) {
      expect((await request(path, user, {})).status).toBe(403);
    }
    expect((await request("/counselling-sessions/unknown", user, {}, "PATCH")).status).toBe(403);
  }
});
