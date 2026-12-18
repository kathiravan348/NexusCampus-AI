import { FixtureSchema, SportTeamSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER } from "../fixtures";
import { server } from "../node";

const tenant = TENANT.riverside;
const send = (
  path: string,
  body: unknown,
  key: string = crypto.randomUUID(),
  user: string = USER.rvHelen,
  method = "POST",
) =>
  fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

it("manages teams, squads, fixtures and append-only contributions", async () => {
  const coach = mockDb.sportTeams.find((row) => row.tenantId === tenant)!.coachStaffProfileIds[0]!;
  const teamInput = {
    sport: "Football",
    name: "New team",
    ageGroup: null,
    gender: "mixed",
    coachStaffProfileIds: [coach],
    active: true,
  };
  const auditCount = mockDb.auditEvents.length;
  const response = await send("/sport-teams", teamInput, "new-team");
  expect(response.status).toBe(201);
  const team = SportTeamSchema.parse(await response.json());
  const replay = await send("/sport-teams", teamInput, "new-team");
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(team);
  expect(mockDb.auditEvents).toHaveLength(auditCount + 1);
  expect(
    (
      await send(
        `/sport-teams/${team.id}`,
        { name: "Updated team" },
        crypto.randomUUID(),
        USER.rvHelen,
        "PATCH",
      )
    ).status,
  ).toBe(200);
  const member = { learnerId: LEARNER.rvOliver, position: null, captain: true };
  const squadPath = `/sport-teams/${team.id}/squad`;
  expect(
    (await send(squadPath, { squad: [member, { ...member, learnerId: LEARNER.rvMia }] })).status,
  ).toBe(422);
  expect((await send(squadPath, { squad: [member] })).status).toBe(200);
  const fixtureResponse = await send("/sport-fixtures", {
    teamId: team.id,
    opponentKind: "school",
    opponentName: "Other school",
    houseId: null,
    startsAt: new Date().toISOString(),
    venue: "Field",
    homeAway: "home",
    eventId: null,
  });
  expect(fixtureResponse.status).toBe(201);
  const fixture = FixtureSchema.parse(await fixtureResponse.json());
  expect(
    (
      await send(
        `/sport-fixtures/${fixture.id}`,
        { status: "postponed" },
        crypto.randomUUID(),
        USER.rvHelen,
        "PATCH",
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await send(
        `/sport-fixtures/${fixture.id}`,
        { status: "scheduled" },
        crypto.randomUUID(),
        USER.rvHelen,
        "PATCH",
      )
    ).status,
  ).toBe(200);
  const resultPath = `/sport-fixtures/${fixture.id}/result`;
  const contributions = `/sport-fixtures/${fixture.id}/contributions`;
  const goal = { learnerId: member.learnerId, kind: "goal", value: 1, minute: null };
  expect((await send(contributions, goal)).status).toBe(409);
  const result = await send(resultPath, { ourScore: 3, theirScore: 1 });
  expect(result.status).toBe(200);
  expect(FixtureSchema.parse(await result.json()).outcome).toBe("win");
  expect((await send(resultPath, { ourScore: 0, theirScore: 0 })).status).toBe(409);
  expect((await send(contributions, { ...goal, learnerId: LEARNER.rvMia })).status).toBe(409);
  expect((await send(contributions, goal)).status).toBe(201);
  expect(JSON.stringify(mockDb.auditEvents.slice(auditCount))).not.toContain(member.learnerId);
});

it("denies guardians and learners on every write before parsing the body", async () => {
  const learner = mockDb.learners.find((row) => row.id === LEARNER.rvOliver)!;
  const learnerUser = mockDb.users.find(
    (row) => row.tenantId === tenant && row.personId === learner.personId,
  )!.id;
  const paths = [
    "/sport-teams",
    "/sport-teams/id/squad",
    "/sport-fixtures",
    "/sport-fixtures/id/result",
    "/sport-fixtures/id/contributions",
    "/training-sessions",
    "/training-attendance",
    "/fitness-records",
  ];
  for (const user of [USER.rvGrace, learnerUser]) {
    for (const path of paths)
      expect((await send(path, {}, crypto.randomUUID(), user)).status).toBe(403);
    for (const path of ["/sport-teams/id", "/sport-fixtures/id"])
      expect((await send(path, {}, crypto.randomUUID(), user, "PATCH")).status).toBe(403);
  }
  const entitlement = mockDb.entitlements.find(
    (row) => row.tenantId === tenant && row.moduleId === "M65",
  )!;
  entitlement.enabled = false;
  for (const path of paths) expect((await send(path, {})).status).toBe(403);
});
