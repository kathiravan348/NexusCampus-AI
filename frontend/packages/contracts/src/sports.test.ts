import { describe, expect, it } from "vitest";
import {
  FitnessRecordSchema,
  FixtureSchema,
  MatchContributionSchema,
  SportTeamSchema,
  TrainingAttendanceSchema,
  TrainingSessionSchema,
  type FitnessRecord,
  type Fixture,
  type SportTeam,
  type TrainingAttendance,
} from "./sports";

type Schema = { parse: (v: unknown) => unknown; safeParse: (v: unknown) => { success: boolean } };

const team: SportTeam = {
  id: "st-1",
  tenantId: "ten-rv",
  sport: "Football",
  name: "U14 girls",
  ageGroup: "U14",
  gender: "girls",
  coachStaffProfileIds: ["sp-coach"],
  squad: [
    { learnerId: "lrn-1", position: "Midfield", captain: true },
    { learnerId: "lrn-2", position: "Goalkeeper", captain: false },
  ],
  active: true,
};

const awayWin: Fixture = {
  id: "fx-1",
  tenantId: "ten-rv",
  teamId: "st-1",
  opponentKind: "school",
  opponentName: "Hillside Academy",
  houseId: null,
  startsAt: "2026-12-12T10:00:00Z",
  venue: "Hillside playing fields",
  homeAway: "away",
  eventId: null,
  status: "played",
  ourScore: 3,
  theirScore: 1,
  outcome: "win",
  createdAt: "2026-11-01T09:00:00Z",
  updatedAt: "2026-12-12T12:00:00Z",
};
const houseFixture: Fixture = {
  ...awayWin,
  id: "fx-2",
  opponentKind: "house",
  opponentName: "Oak house",
  houseId: "h-2",
  homeAway: "home",
  status: "scheduled",
  ourScore: null,
  theirScore: null,
  outcome: null,
  updatedAt: "2026-11-01T09:00:00Z",
};

const goal = {
  id: "mc-1",
  tenantId: "ten-rv",
  fixtureId: "fx-1",
  learnerId: "lrn-1",
  kind: "goal",
  value: 1,
  minute: 23,
};

const session = {
  id: "ts-1",
  tenantId: "ten-rv",
  teamId: "st-1",
  startsAt: "2026-12-16T15:30:00Z",
  durationMinutes: 75,
  focus: "Pressing and transitions",
  coachStaffProfileId: "sp-coach",
};

const present: TrainingAttendance = {
  id: "ta-1",
  tenantId: "ten-rv",
  sessionId: "ts-1",
  learnerId: "lrn-1",
  status: "present",
  clientId: "0a1b2c3d-4e5f-4a7b-9c8d-f708192a3b4c",
  deviceId: "dev-coach",
  recordedByStaffProfileId: "sp-coach",
  at: "2026-12-16T15:31:00Z",
};

const sprint: FitnessRecord = {
  id: "fr-1",
  tenantId: "ten-rv",
  learnerId: "lrn-1",
  testName: "20 m sprint",
  value: 3.42,
  unit: "seconds",
  testedOn: "2026-11-20",
  notes: null,
  recordedByStaffProfileId: "sp-coach",
  createdAt: "2026-11-20T11:00:00Z",
};

describe("sports contracts accept the M65 records", () => {
  it.each<[string, Schema, unknown]>([
    ["an U14 girls' squad with a captain", SportTeamSchema, team],
    ["a played away win 3–1", FixtureSchema, awayWin],
    ["a house fixture", FixtureSchema, houseFixture],
    ["a postponed fixture", FixtureSchema, { ...houseFixture, id: "fx-3", status: "postponed" }],
    ["a goal", MatchContributionSchema, goal],
    [
      "an assist",
      MatchContributionSchema,
      { ...goal, id: "mc-2", learnerId: "lrn-2", kind: "assist", minute: null },
    ],
    ["a training session", TrainingSessionSchema, session],
    ["a present mark", TrainingAttendanceSchema, present],
    [
      "an injured mark",
      TrainingAttendanceSchema,
      { ...present, id: "ta-2", learnerId: "lrn-2", status: "injured" },
    ],
    ["a 20 m sprint record", FitnessRecordSchema, sprint],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("sports contracts reject unsafe records", () => {
  it.each<[string, Schema, Record<string, unknown>]>([
    ["an AI rating key", SportTeamSchema, { ...team, aiRating: 4 }],
    [
      "two captains",
      SportTeamSchema,
      { ...team, squad: team.squad.map((m) => ({ ...m, captain: true })) },
    ],
    [
      "a duplicate squad member",
      SportTeamSchema,
      { ...team, squad: [team.squad[0], team.squad[0]] },
    ],
    ["a house fixture without houseId", FixtureSchema, { ...houseFixture, houseId: null }],
    ["a school fixture with houseId", FixtureSchema, { ...awayWin, houseId: "h-1" }],
    ["played without scores", FixtureSchema, { ...awayWin, ourScore: null, theirScore: null }],
    ["a win at 1–3", FixtureSchema, { ...awayWin, ourScore: 1, theirScore: 3 }],
    [
      "scores on a scheduled fixture",
      FixtureSchema,
      { ...houseFixture, ourScore: 0, theirScore: 0, outcome: "draw" },
    ],
    ["value 0", MatchContributionSchema, { ...goal, value: 0 }],
    ["a 10-minute session", TrainingSessionSchema, { ...session, durationMinutes: 10 }],
    ["a mark with a note", TrainingAttendanceSchema, { ...present, note: "twisted ankle" }],
    ["a non-uuid clientId", TrainingAttendanceSchema, { ...present, clientId: "local-1" }],
    ["a negative fitness value", FitnessRecordSchema, { ...sprint, value: -1 }],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});
