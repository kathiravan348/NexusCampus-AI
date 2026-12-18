import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, roleId } from "../fixtures";
import { INTERNSHIP } from "../fixtures/ids-stage6-internships";
import { server } from "../node";

const nb = TENANT.northbridge;
const sofia = INTERNSHIP.nb.sofia;
function roleUser(role: "admin" | "teacher" | "guardian" | "learner", tenantId: string = nb) {
  return mockDb.roleAssignments.find(
    (row) => row.tenantId === tenantId && row.roleId === roleId(tenantId, role),
  )!.userId;
}
function asRole(personId: string, role: "teacher" | "learner") {
  const user = mockDb.users.find((row) => row.tenantId === nb && row.personId === personId)!;
  const assignment = mockDb.roleAssignments.find(
    (row) => row.tenantId === nb && row.roleId === roleId(nb, role),
  )!;
  user.status = "active";
  mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== user.id);
  mockDb.roleAssignments.push({ ...assignment, id: "m68-test-assignment", userId: user.id });
  return user.id;
}
function learnerUser() {
  return asRole(mockDb.learners.find((row) => row.id === LEARNER.nbSofia)!.personId, "learner");
}
function send(
  path: string,
  body: unknown,
  user = roleUser("admin"),
  method = "POST",
  key = crypto.randomUUID(),
  tenantId: string = nb,
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: user,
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

it("saves, returns, resubmits and approves a logbook week", async () => {
  const user = learnerUser();
  const internship = mockDb.internships.find((row) => row.id === sofia)!;
  internship.status = "active";
  mockDb.logbookEntries = mockDb.logbookEntries.filter((row) => row.internshipId !== sofia);
  internship.startsOn = "2026-01-01";
  internship.endsOn = "2027-12-31";
  const body = {
    internshipId: sofia,
    weekStarting: "2026-12-07",
    tasks: "Private tasks",
    learning: "Private learning",
    hours: 20,
    submit: false,
    clientId: crypto.randomUUID(),
    deviceId: "device",
  };
  const save = (input: unknown) => send("/logbook-entries", input, user);
  const created = await save(body);
  expect(created.status).toBe(201);
  const entry = await created.json();
  expect(entry.status).toBe("draft");
  expect((await save({ ...body, hours: 21 })).status).toBe(200);
  const submitted = { ...body, hours: 21, submit: true };
  expect((await save(submitted)).status).toBe(200);
  expect((await save({ ...body, clientId: crypto.randomUUID() })).status).toBe(409);
  expect(
    (await save({ ...body, clientId: crypto.randomUUID(), weekStarting: "2026-12-08" })).status,
  ).toBe(422);
  expect((await save({ ...body, internshipId: INTERNSHIP.nb.aiden })).status).toBe(404);
  const path = `/logbook-entries/${entry.id}`;
  expect((await send(path + "/approve", {}, roleUser("teacher"))).status).toBe(403);
  const returned = await send(path + "/return", { supervisorComment: "Private comment" });
  expect(returned.status).toBe(200);
  expect(await returned.json()).toMatchObject({
    status: "returned",
    supervisorComment: "Private comment",
  });
  expect((await save(submitted)).status).toBe(200);
  const approved = await send(path + "/approve", {});
  expect(approved.status).toBe(200);
  expect(await approved.json()).toMatchObject({ status: "approved", supervisorComment: null });
  expect((await save(submitted)).status).toBe(200);
  const conflict = await save({ ...submitted, hours: 22 });
  expect(conflict.status).toBe(409);
  const privateValues = [body.tasks, body.learning, "Private comment", LEARNER.nbSofia];
  const output =
    JSON.stringify(mockDb.auditEvents.filter((row) => row.moduleId === "M68")) +
    (await conflict.text());
  for (const value of privateValues) expect(output).not.toContain(value);
});
