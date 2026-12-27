import {
  ApiErrorSchema,
  FitnessRecordSchema,
  FixtureSchema,
  MatchContributionSchema,
  SportTeamSchema,
  TrainingAttendanceSchema,
  TrainingSessionSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, ofTenant } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER, roleId } from "../fixtures";
import { SPORT_FIXTURE, SPORT_TEAM, TRAINING_SESSION } from "../fixtures/ids-stage6-sports";
import { server } from "../node";
import type { Parser } from "./route";
import { nextFirst } from "./route";

const rv = TENANT.riverside;
const TeamPage = pageSchema(SportTeamSchema);
const FixturePage = pageSchema(FixtureSchema);
const ContributionPage = pageSchema(MatchContributionSchema);
const SessionPage = pageSchema(TrainingSessionSchema);
const AttendancePage = pageSchema(TrainingAttendanceSchema);
const FitnessPage = pageSchema(FitnessRecordSchema);

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function read<T>(response: Promise<Response>, schema: Parser<{ items: T[] }>) {
  const result = await response;
  expect(result.status, result.url).toBe(200);
  return schema.parse(await result.json()).items;
}

function learnerUser(id: string) {
  const learner = mockDb.learners.find((row) => row.id === id)!;
  return mockDb.users.find(
    (row) => row.tenantId === learner.tenantId && row.personId === learner.personId,
  )!.id;
}

function adminUser(tenantId: string) {
  return mockDb.roleAssignments.find(
    (row) => row.tenantId === tenantId && row.roleId === roleId(tenantId, "admin"),
  )!.userId;
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M65 read handlers", () => {
  it.each([rv, TENANT.northbridge, TENANT.harmony])(
    "returns tenant records in contract order for %s",
    async (tenant) => {
      const load = <T>(path: string, schema: Parser<{ items: T[] }>) =>
        read(get(path, adminUser(tenant), tenant), schema);
      const rows = <T extends { tenantId: string }>(items: readonly T[]) => ofTenant(items, tenant);
      const session = rows(mockDb.trainingSessions)[0]!;
      const fitness = rows(mockDb.fitnessRecords)[0]!;
      mockDb.trainingSessions.push({
        ...session,
        id: "earlier-session",
        startsAt: "2026-10-01T00:00:00Z",
      });
      mockDb.fitnessRecords.push({ ...fitness, id: "later-fitness", testedOn: "2026-12-15" });
      mockDb.sportTeams.reverse();
      mockDb.sportFixtures.reverse();
      mockDb.trainingAttendance.reverse();
      expect(await load("/sport-teams", TeamPage)).toEqual(
        rows(mockDb.sportTeams).sort((a, b) => a.name.localeCompare(b.name)),
      );
      expect(await load("/sport-fixtures", FixturePage)).toEqual(
        rows(mockDb.sportFixtures).sort(nextFirst((row) => row.startsAt)),
      );
      expect(await load("/match-contributions", ContributionPage)).toEqual(
        rows(mockDb.matchContributions),
      );
      expect(await load("/training-sessions", SessionPage)).toEqual(
        rows(mockDb.trainingSessions).sort(nextFirst((row) => row.startsAt)),
      );
      expect(await load(`/training-attendance?sessionId=${session.id}`, AttendancePage)).toEqual(
        rows(mockDb.trainingAttendance).sort((a, b) => a.at.localeCompare(b.at)),
      );
      expect(await load("/fitness-records", FitnessPage)).toEqual(
        rows(mockDb.fitnessRecords).sort((a, b) => b.testedOn.localeCompare(a.testedOn)),
      );
    },
  );

  it.each([
    ["/sport-teams?active=false", TeamPage, 0],
    ["/sport-teams?active=true", TeamPage, 2],
    [`/sport-fixtures?teamId=${SPORT_TEAM.rv.football}`, FixturePage, 1],
    ["/sport-fixtures?status=scheduled", FixturePage, 0],
    ["/sport-fixtures?from=2026-12-12", FixturePage, 1],
    ["/sport-fixtures?to=2026-12-12", FixturePage, 1],
    [`/match-contributions?fixtureId=${SPORT_FIXTURE.rv.oakridge}`, ContributionPage, 2],
    [`/training-sessions?teamId=${SPORT_TEAM.rv.athletics}`, SessionPage, 0],
    ["/training-sessions?from=2026-12-11", SessionPage, 0],
    ["/training-sessions?to=2026-12-09", SessionPage, 0],
    [`/fitness-records?learnerId=${LEARNER.rvOliver}`, FitnessPage, 1],
    [`/fitness-records?learnerId=${LEARNER.rvLeo}`, FitnessPage, 0],
    [`/sport-fixtures?teamId=${SPORT_TEAM.nb.basketball}`, FixturePage, 0],
    [`/match-contributions?fixtureId=${SPORT_FIXTURE.nb.westport}`, ContributionPage, 0],
    [`/training-sessions?teamId=${SPORT_TEAM.nb.basketball}`, SessionPage, 0],
    [`/fitness-records?learnerId=${LEARNER.nbJordan}`, FitnessPage, 0],
  ] as const)("filters %s", async (path, schema, count) => {
    expect(await read<{ id: string }>(get(path), schema)).toHaveLength(count);
  });

  it("applies date filters in the tenant calendar", async () => {
    const tenant = TENANT.northbridge;
    const fixture = mockDb.sportFixtures.find((row) => row.id === SPORT_FIXTURE.nb.harbour)!;
    const session = mockDb.trainingSessions.find(
      (row) => row.id === TRAINING_SESSION.nb.basketball,
    )!;
    fixture.startsAt = session.startsAt = "2027-01-23T02:00:00Z";
    const query = "?from=2027-01-22&to=2027-01-22";
    const admin = adminUser(tenant);
    expect(await read(get(`/sport-fixtures${query}`, admin, tenant), FixturePage)).toEqual([
      fixture,
    ]);
    expect(await read(get(`/training-sessions${query}`, admin, tenant), SessionPage)).toEqual([
      session,
    ]);
  });

  it("limits learner and guardian rows to their own learners and leaves squads intact", async () => {
    const team = mockDb.sportTeams.find((row) => row.id === SPORT_TEAM.rv.football)!;
    mockDb.sportTeams.find((row) => row.id === SPORT_TEAM.rv.athletics)!.active = false;
    const originalSquad = structuredClone(team.squad);
    for (const user of [learnerUser(LEARNER.rvOliver), USER.rvGrace]) {
      const teams = await read(get("/sport-teams", user), TeamPage);
      expect(teams).toEqual([{ ...team, squad: [originalSquad[0]] }]);
      expect(await read(get("/sport-teams?active=false", user), TeamPage)).toEqual([]);
      expect(await read(get("/sport-fixtures", user), FixturePage)).toHaveLength(2);
      const contributions = await read(get("/match-contributions", user), ContributionPage);
      expect(contributions.map((row) => row.learnerId)).toEqual(
        user === USER.rvGrace ? [LEARNER.rvMia, LEARNER.rvOliver] : [LEARNER.rvOliver],
      );
      const sessions = await read(get("/training-sessions", user), SessionPage);
      expect(sessions.map((row) => row.id)).toEqual([TRAINING_SESSION.rv.football]);
      const attendance = await read(
        get(`/training-attendance?sessionId=${TRAINING_SESSION.rv.football}`, user),
        AttendancePage,
      );
      expect(attendance.map((row) => row.learnerId)).toEqual([LEARNER.rvOliver]);
    }
    expect(team.squad).toEqual(originalSquad);
  });

  it("scopes staff reads to coached teams and active profiles", async () => {
    const user = mockDb.users.find((row) => row.id === USER.rvTom)!;
    const staff = mockDb.roleProfiles.find(
      (row) => row.tenantId === rv && row.kind === "staff" && row.personId === user.personId,
    )!;
    const football = mockDb.sportTeams.find((row) => row.id === SPORT_TEAM.rv.football)!;
    football.coachStaffProfileIds = [staff.id];
    const athletics = mockDb.sportTeams.find((row) => row.id === SPORT_TEAM.rv.athletics)!;
    athletics.coachStaffProfileIds = ["other-coach"];
    const session = mockDb.trainingSessions.find((row) => row.id === TRAINING_SESSION.rv.football)!;
    mockDb.trainingSessions.push({ ...session, id: "other-session", teamId: athletics.id });
    const teams = await read(get("/sport-teams", user.id), TeamPage);
    expect(teams.find((row) => row.id === football.id)?.squad).toEqual(football.squad);
    expect(teams.find((row) => row.id === athletics.id)?.squad).toEqual([]);
    expect(await read(get("/training-sessions", user.id), SessionPage)).toEqual([session]);
    expect(
      await read(get(`/training-attendance?sessionId=${session.id}`, user.id), AttendancePage),
    ).toHaveLength(3);
    expect(await read(get("/match-contributions", user.id), ContributionPage)).toEqual(
      mockDb.matchContributions.filter((row) => row.fixtureId === SPORT_FIXTURE.rv.oakridge),
    );
    expect((await get("/training-attendance?sessionId=other-session", user.id)).status).toBe(404);
    staff.effectiveTo = "2000-01-01";
    expect(await read(get("/training-sessions", user.id), SessionPage)).toEqual([]);
    expect((await get(`/training-attendance?sessionId=${session.id}`, user.id)).status).toBe(404);
  });

  it("requires the specific fitness permission and denies foreign sessions", async () => {
    expect(await read(get("/fitness-records"), FitnessPage)).toHaveLength(1);
    const adminRoles = new Set(
      mockDb.roleAssignments
        .filter((row) => row.tenantId === rv && row.userId === USER.rvHelen)
        .map((row) => row.roleId),
    );
    for (const role of ofTenant(mockDb.roles, rv)) {
      if (adminRoles.has(role.id)) {
        role.permissions = role.permissions.filter(
          (permission) => permission !== "m65.fitness.record",
        );
      }
    }
    for (const user of [learnerUser(LEARNER.rvOliver), USER.rvGrace, USER.rvTom, USER.rvHelen]) {
      const response = await get("/fitness-records", user);
      expect(response.status, user).toBe(403);
      expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("forbidden");
    }
    expect(
      (await get(`/training-attendance?sessionId=${TRAINING_SESSION.nb.basketball}`)).status,
    ).toBe(404);
  });

  it.each([
    ["/sport-teams", "active", "yes"],
    ["/sport-fixtures", "status", "Private opponent"],
    ["/sport-fixtures", "teamId", ""],
    ["/sport-fixtures", "from", "2026-02-30"],
    ["/sport-fixtures", "to", "yesterday"],
    ["/match-contributions", "fixtureId", ""],
    ["/training-sessions", "teamId", ""],
    ["/training-sessions", "from", "Private focus"],
    ["/training-sessions", "to", "2026-02-30"],
    ["/training-attendance", "sessionId", ""],
    ["/fitness-records", "learnerId", ""],
  ])("rejects invalid %s filters without echoing values", async (path, filter, value) => {
    const response = await get(`${path}?${filter}=${encodeURIComponent(value)}`);
    expect(response.status).toBe(400);
    const { error } = ApiErrorSchema.parse(await response.json());
    expect(error.code).toBe("invalid_request");
    expect(error.details).toEqual([{ path: filter, message: "Invalid filter value" }]);
  });

  it("requires a session id for attendance", async () => {
    const response = await get("/training-attendance");
    expect(response.status).toBe(400);
    expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("invalid_request");
  });
});
