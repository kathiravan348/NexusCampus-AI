import {
  FitnessRecordSchema,
  FixtureOutcomeSchema,
  FixtureSchema,
  FixtureStatusSchema,
  MatchContributionSchema,
  OpponentKindSchema,
  SportTeamSchema,
  TeamGenderSchema,
  TrainingAttendanceSchema,
  TrainingAttendanceStatusSchema,
  TrainingSessionSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { CAMPUS_EVENTS } from "./activities";
import { HOUSES } from "./activities-2";
import { PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import { CAMPUS_EVENT } from "./ids-stage6-activities";
import * as IDS from "./ids-stage6-sports";
import { ROLE_PROFILES } from "./role-profiles";
import { MATCH_CONTRIBUTIONS, SPORT_FIXTURES, SPORT_TEAMS } from "./sports";
import { FITNESS_RECORDS, TRAINING_ATTENDANCE, TRAINING_SESSIONS } from "./sports-2";

const fixtureSets = [
  [SportTeamSchema, SPORT_TEAMS, IDS.SPORT_TEAM],
  [FixtureSchema, SPORT_FIXTURES, IDS.SPORT_FIXTURE],
  [MatchContributionSchema, MATCH_CONTRIBUTIONS, IDS.MATCH_CONTRIBUTION],
  [TrainingSessionSchema, TRAINING_SESSIONS, IDS.TRAINING_SESSION],
  [TrainingAttendanceSchema, TRAINING_ATTENDANCE, IDS.TRAINING_ATTENDANCE],
  [FitnessRecordSchema, FITNESS_RECORDS, IDS.FITNESS_RECORD],
] as const;

const m65Tenants = new Set<string>([TENANT.riverside, TENANT.northbridge, TENANT.harmony]);
const profiles = new Map(ROLE_PROFILES.map((row) => [row.id, row]));
const learnerKeys = Object.keys(LEARNER) as (keyof typeof LEARNER)[];
const learnerPeople = new Map<string, string>(
  learnerKeys.map((key) => [LEARNER[key], PERSON[key]]),
);
const learnerTenants = new Map<string, string>(
  ROLE_PROFILES.filter((row) => row.kind === "learner").map((row) => [row.personId, row.tenantId]),
);
const teams = new Map(SPORT_TEAMS.map((row) => [row.id, row]));
const fixtures = new Map(SPORT_FIXTURES.map((row) => [row.id, row]));
const sessions = new Map(TRAINING_SESSIONS.map((row) => [row.id, row]));
const houses = new Map(HOUSES.map((row) => [row.id, row]));
const events = new Map(CAMPUS_EVENTS.map((row) => [row.id, row]));

function expectStaff(profileId: string, tenantId: string, rowId: string) {
  expect(profiles.get(profileId), rowId).toMatchObject({ tenantId, kind: "staff" });
}

function expectLearner(learnerId: string, tenantId: string, rowId: string) {
  expect(learnerTenants.get(learnerPeople.get(learnerId) ?? ""), rowId).toBe(tenantId);
}

describe("Stage 6 M65 fixtures (NEX-546)", () => {
  it("parses every row, uses every stable ID once, and restricts to rv, nb and hm", () => {
    const allIds: string[] = [];
    for (const [schema, rows, ids] of fixtureSets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        expect(m65Tenants.has(row.tenantId), row.id).toBe(true);
        allIds.push(row.id);
      }
      const stableIds = Object.values(ids).flatMap((group) => Object.values(group));
      expect(rows.map((row) => row.id).sort()).toEqual(stableIds.sort());
    }
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("covers team genders, coaches, squads, captain, empty squad and inactive team", () => {
    expect(new Set(SPORT_TEAMS.map((row) => row.tenantId))).toEqual(m65Tenants);
    for (const tenantId of m65Tenants) {
      const own = SPORT_TEAMS.filter((row) => row.tenantId === tenantId);
      expect(own.length, tenantId).toBeGreaterThanOrEqual(1);
      expect(own.length, tenantId).toBeLessThanOrEqual(2);
    }
    expect(new Set(SPORT_TEAMS.map((row) => row.gender))).toEqual(
      new Set(TeamGenderSchema.options),
    );
    expect(SPORT_TEAMS.some((row) => !row.active)).toBe(true);
    expect(SPORT_TEAMS.some((row) => row.ageGroup === null)).toBe(true);
    expect(SPORT_TEAMS.some((row) => row.squad.length === 0)).toBe(true);
    expect(SPORT_TEAMS.some((row) => row.squad.some((member) => member.captain))).toBe(true);
    for (const team of SPORT_TEAMS) {
      for (const coach of team.coachStaffProfileIds) expectStaff(coach, team.tenantId, team.id);
      for (const member of team.squad) expectLearner(member.learnerId, team.tenantId, team.id);
    }
  });

  it("covers fixture statuses, opponent kinds, outcomes, house and relay event links", () => {
    expect(new Set(SPORT_FIXTURES.map((row) => row.status))).toEqual(
      new Set(FixtureStatusSchema.options),
    );
    expect(new Set(SPORT_FIXTURES.map((row) => row.opponentKind))).toEqual(
      new Set(OpponentKindSchema.options),
    );
    const played = SPORT_FIXTURES.filter((row) => row.status === "played");
    expect(new Set(played.map((row) => row.outcome))).toEqual(
      new Set(FixtureOutcomeSchema.options),
    );
    expect(SPORT_FIXTURES.some((row) => row.eventId === CAMPUS_EVENT.rv.relayMeet)).toBe(true);

    for (const fixture of SPORT_FIXTURES) {
      expect(teams.get(fixture.teamId), fixture.id).toMatchObject({ tenantId: fixture.tenantId });
      if (fixture.houseId !== null) {
        expect(houses.get(fixture.houseId), fixture.id).toMatchObject({
          tenantId: fixture.tenantId,
          active: true,
        });
      }
      if (fixture.eventId !== null) {
        expect(events.get(fixture.eventId)?.tenantId, fixture.id).toBe(fixture.tenantId);
      }
    }
  });

  it("ties match contributions to played fixtures and squad members", () => {
    expect(new Set(MATCH_CONTRIBUTIONS.map((row) => row.kind)).size).toBeGreaterThanOrEqual(3);
    for (const row of MATCH_CONTRIBUTIONS) {
      const fixture = fixtures.get(row.fixtureId);
      expect(fixture, row.id).toMatchObject({ tenantId: row.tenantId, status: "played" });
      const team = teams.get(fixture?.teamId ?? "");
      expect(team, row.id).toMatchObject({ tenantId: row.tenantId });
      expectLearner(row.learnerId, row.tenantId, row.id);
      expect(
        team?.squad.some((member) => member.learnerId === row.learnerId),
        row.id,
      ).toBe(true);
    }
  });

  it("keeps training sessions, pitch-side attendance and append-only correction valid", () => {
    expect(TRAINING_SESSIONS.length).toBeGreaterThanOrEqual(2);
    expect(TRAINING_SESSIONS.length).toBeLessThanOrEqual(4);
    for (const session of TRAINING_SESSIONS) {
      const team = teams.get(session.teamId);
      expect(team, session.id).toMatchObject({ tenantId: session.tenantId });
      expect(team?.coachStaffProfileIds, session.id).toContain(session.coachStaffProfileId);
      expectStaff(session.coachStaffProfileId, session.tenantId, session.id);
    }

    expect(new Set(TRAINING_ATTENDANCE.map((row) => row.status))).toEqual(
      new Set(TrainingAttendanceStatusSchema.options),
    );
    expect(TRAINING_ATTENDANCE.some((row) => row.deviceId !== null)).toBe(true);
    expect(new Set(TRAINING_ATTENDANCE.map((row) => row.clientId)).size).toBe(
      TRAINING_ATTENDANCE.length,
    );

    const bySessionLearner = new Map<string, (typeof TRAINING_ATTENDANCE)[number][]>();
    for (const mark of TRAINING_ATTENDANCE) {
      const session = sessions.get(mark.sessionId);
      expect(session, mark.id).toMatchObject({ tenantId: mark.tenantId });
      const team = teams.get(session?.teamId ?? "");
      expect(team, mark.id).toMatchObject({ tenantId: mark.tenantId });
      expect(team?.coachStaffProfileIds, mark.id).toContain(mark.recordedByStaffProfileId);
      expect(
        team?.squad.some((member) => member.learnerId === mark.learnerId),
        mark.id,
      ).toBe(true);
      expectLearner(mark.learnerId, mark.tenantId, mark.id);

      const start = Date.parse(session?.startsAt ?? "");
      const end = start + (session?.durationMinutes ?? 0) * 60_000;
      const markedAt = Date.parse(mark.at);
      expect(markedAt, mark.id).toBeGreaterThanOrEqual(start);
      expect(markedAt, mark.id).toBeLessThanOrEqual(end);

      const key = `${mark.sessionId}/${mark.learnerId}`;
      const list = bySessionLearner.get(key) ?? [];
      list.push(mark);
      bySessionLearner.set(key, list);
    }

    const corrections = [...bySessionLearner.values()].filter((marks) => marks.length === 2);
    expect(corrections).toHaveLength(1);
    const [first, second] = corrections[0] ?? [];
    expect(first?.id).toBe(IDS.TRAINING_ATTENDANCE.rv.leoAbsent);
    expect(second?.id).toBe(IDS.TRAINING_ATTENDANCE.rv.leoCorrection);
    expect(Date.parse(second?.at ?? "")).toBeGreaterThan(Date.parse(first?.at ?? ""));
  });

  it("keeps fitness records neutral, same-tenant and free of health narrative", () => {
    expect(FITNESS_RECORDS.length).toBeGreaterThanOrEqual(2);
    expect(FITNESS_RECORDS.length).toBeLessThanOrEqual(3);
    const forbidden = /injur|diagnos|condition|weight|overweight|asthma/i;
    for (const record of FITNESS_RECORDS) {
      expectLearner(record.learnerId, record.tenantId, record.id);
      expectStaff(record.recordedByStaffProfileId, record.tenantId, record.id);
      if (record.notes !== null) {
        expect(record.notes, record.id).not.toMatch(forbidden);
      }
      expect(record.testName, record.id).not.toMatch(forbidden);
    }
  });

  it("keeps phone numbers, emails and 8+ digit strings out of fixture text", () => {
    const serialized = JSON.stringify(fixtureSets.map(([, rows]) => rows));
    expect(serialized).not.toMatch(/\d{8,}/);
    expect(serialized).not.toMatch(
      /\+\d[\d ()-]{5,}\d|"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/,
    );
    expect(serialized).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
  });
});
