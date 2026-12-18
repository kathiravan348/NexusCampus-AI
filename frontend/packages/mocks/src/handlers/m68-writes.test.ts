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
function asRole(personId: string, role: "teacher" | "learner" | "guardian") {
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

it("creates and transitions internships, with one audit per key", async () => {
  const original = mockDb.internships.find((row) => row.id === sofia)!;
  const { id, tenantId, status, terminatedReason, createdAt, updatedAt, ...body } = original;
  const admin = mockDb.users.find((row) => row.id === roleUser("admin"))!;
  const mentor = mockDb.roleProfiles.find(
    (row) =>
      row.tenantId === nb &&
      row.kind === "staff" &&
      row.status === "active" &&
      row.personId !== admin.personId,
  )!;
  body.mentorStaffProfileId = mentor.id;
  const prior = mentor.status;
  mentor.status = "inactive";
  expect((await send("/internships", body)).status).toBe(409);
  mentor.status = prior;
  const key = crypto.randomUUID();
  const before = mockDb.auditEvents.length;
  const result = await send("/internships", body, roleUser("admin"), "POST", key);
  expect(result.status).toBe(201);
  const added = await result.json();
  expect(added.status).toBe("planned");
  expect((await send("/internships", body, roleUser("admin"), "POST", key)).status).toBe(200);
  expect(mockDb.auditEvents.length).toBe(before + 1);
  const path = `/internships/${added.id}`;
  const patch = (input: unknown) => send(path, input, roleUser("admin"), "PATCH");
  expect((await patch({ status: "terminated" })).status).toBe(422);
  expect((await patch({ status: "active" })).status).toBe(200);
  expect((await patch({ status: "completed" })).status).toBe(200);
  expect((await patch({ status: "active" })).status).toBe(409);
  const audit = JSON.stringify(mockDb.auditEvents.slice(before));
  expect(audit).not.toContain(body.learnerId);
  expect(audit).not.toContain(body.supervisorEmail);
  expect([id, tenantId, status, terminatedReason, createdAt, updatedAt]).toHaveLength(6);
});

it("scopes employer reviews and summary decisions to staff", async () => {
  const internship = mockDb.internships.find((row) => row.id === sofia)!;
  const teacherPerson = mockDb.users.find((row) => row.id === roleUser("teacher"))!.personId;
  const mentor = mockDb.roleProfiles.find(
    (row) => row.tenantId === nb && row.kind === "staff" && row.personId === teacherPerson,
  )!;
  internship.mentorStaffProfileId = mentor.id;
  internship.status = "active";
  const teacher = asRole(mentor.personId, "teacher");
  const path = `/internships/${sofia}/employer-reviews`;
  mockDb.employerReviews = mockDb.employerReviews.filter((r) => r.internshipId !== sofia);
  const body = {
    stage: "mid",
    ratings: [{ criterion: "Private criterion", score: 4 }],
    comments: "Private employer comment",
    recommendHire: true,
  };
  const reviewKey = crypto.randomUUID();
  expect((await send(path, body, teacher, "POST", reviewKey)).status).toBe(201);
  expect((await send(path, body, teacher)).status).toBe(409);
  internship.mentorStaffProfileId = "other";
  expect((await send(path, body, teacher, "POST", reviewKey)).status).toBe(404);
  expect((await send(path, { ...body, stage: "final" }, teacher)).status).toBe(404);
  const summary = mockDb.logbookSummaries.find((s) => s.internshipId === sofia)!;
  summary.decision = "pending";
  summary.decidedAt = null;
  summary.decidedByStaffProfileId = null;
  const decide = `/logbook-summaries/${summary.id}/decide`;
  const decision = { decision: "edited", summary: "Private replacement" };
  expect((await send(decide, decision, teacher)).status).toBe(403);
  const response = await send(decide, decision);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject(decision);
  expect((await send(decide, decision)).status).toBe(409);
  const guardianPerson = mockDb.users.find((row) => row.id === roleUser("guardian"))!.personId;
  for (const user of [learnerUser(), asRole(guardianPerson, "guardian")]) {
    // Isolate non-staff actors even when a demo person holds multiple profiles.
    const person = mockDb.users.find((row) => row.id === user)!;
    mockDb.roleProfiles = mockDb.roleProfiles.filter(
      (row) => row.personId !== person.personId || row.kind !== "staff",
    );
    for (const [route, method] of [
      ["/internships", "POST"],
      [`/internships/${sofia}`, "PATCH"],
      [path, "POST"],
      [decide, "POST"],
      ["/logbook-entries/unknown/approve", "POST"],
      ["/logbook-entries/unknown/return", "POST"],
    ])
      expect((await send(route!, {}, user, method)).status, route).toBe(403);
  }
  expect(
    (
      await send(
        "/internships",
        {},
        roleUser("admin", TENANT.riverside),
        "POST",
        crypto.randomUUID(),
        TENANT.riverside,
      )
    ).status,
  ).toBe(403);
  const audit = JSON.stringify(mockDb.auditEvents);
  expect(audit).not.toContain(body.comments);
  expect(audit).not.toContain(body.ratings[0]!.criterion);
  expect(audit).not.toContain(decision.summary);
});
