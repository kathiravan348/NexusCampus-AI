import { TrainingSessionSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";

const tenant = TENANT.riverside;
const send = (path: string, body: unknown, user: string = USER.rvHelen) =>
  fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

it("scopes coaches and appends attendance once per client id", async () => {
  const user = mockDb.users.find((row) => row.id === USER.rvTom)!;
  const staff = mockDb.roleProfiles.find(
    (row) => row.tenantId === tenant && row.personId === user.personId && row.kind === "staff",
  )!;
  const teams = mockDb.sportTeams.filter((row) => row.tenantId === tenant);
  const team = teams[0]!;
  team.coachStaffProfileIds = [staff.id];
  teams[1]!.coachStaffProfileIds = ["other"];
  const body = {
    teamId: team.id,
    startsAt: new Date().toISOString(),
    durationMinutes: 60,
    focus: "Practice",
  };
  expect(
    (await send("/training-sessions", { ...body, teamId: teams[1]!.id }, user.id)).status,
  ).toBe(404);
  const response = await send("/training-sessions", body, user.id);
  expect(response.status).toBe(201);
  const session = TrainingSessionSchema.parse(await response.json());
  const mark = {
    sessionId: session.id,
    learnerId: team.squad[0]!.learnerId,
    status: "present",
    clientId: crypto.randomUUID(),
    deviceId: "device",
    at: new Date().toISOString(),
  };
  const nonMember = mockDb.learners.find(
    (row) => row.tenantId === tenant && !team.squad.some((member) => member.learnerId === row.id),
  )!;
  const conflict = await send(
    "/training-attendance",
    { ...mark, learnerId: nonMember.id },
    user.id,
  );
  expect(conflict.status).toBe(409);
  expect(await conflict.text()).not.toContain(nonMember.id);
  const count = mockDb.trainingAttendance.length;
  expect((await send("/training-attendance", mark, user.id)).status).toBe(201);
  expect((await send("/training-attendance", mark, user.id)).status).toBe(200);
  expect((await send("/training-attendance", { ...mark, deviceId: "other" }, user.id)).status).toBe(
    409,
  );
  expect(mockDb.trainingAttendance).toHaveLength(count + 1);
});

it("requires restricted fitness permission and audits only field names", async () => {
  const learner = mockDb.learners.find((row) => row.tenantId === tenant)!;
  const body = {
    learnerId: learner.id,
    testName: "Sprint",
    value: 123.456,
    unit: "seconds",
    testedOn: "2020-01-01",
    notes: "Private test note",
  };
  const invalid = await send("/fitness-records", { ...body, value: -123.456 });
  expect(invalid.status).toBe(422);
  const error = await invalid.text();
  for (const value of [learner.id, "-123.456", body.notes]) expect(error).not.toContain(value);
  const count = mockDb.auditEvents.length;
  expect((await send("/fitness-records", body)).status).toBe(201);
  const audit = JSON.stringify(mockDb.auditEvents.slice(count));
  for (const value of [learner.id, body.value.toString(), body.notes])
    expect(audit).not.toContain(value);
  for (const role of mockDb.roles.filter((row) => row.tenantId === tenant)) {
    role.permissions = role.permissions.filter((permission) => permission !== "m65.fitness.record");
  }
  expect((await send("/fitness-records", body)).status).toBe(403);
  expect((await send("/training-sessions", {}, USER.rvGrace)).status).toBe(403);
});
