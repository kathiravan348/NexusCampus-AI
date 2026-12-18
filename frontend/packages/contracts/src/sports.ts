import { z } from "zod";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";

/**
 * M65 sports & athletics contracts (NEX-505, D192 rule 2): teams and squads, fixtures against schools, houses or clubs,
 * match contributions, training sessions with pitch-side attendance (L2), and fitness records.
 *
 * Fitness records are health-like data: restricted to coaches and the health team, sealed by the build, never sent to
 * AI, rankings or another learner's view. Training marks carry no free text; injury detail belongs to M61. No AI here.
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;

export const TeamGenderSchema = z.enum(["boys", "girls", "mixed", "open"]);
export type TeamGender = z.infer<typeof TeamGenderSchema>;

export const SquadMemberSchema = z.strictObject({
  learnerId: IdSchema,
  position: trimmed(30).nullable(),
  captain: z.boolean(),
});
export type SquadMember = z.infer<typeof SquadMemberSchema>;

const SportTeamBaseSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  sport: trimmed(40),
  name: NameSchema,
  ageGroup: trimmed(20).nullable(),
  gender: TeamGenderSchema,
  coachStaffProfileIds: z
    .array(IdSchema)
    .min(1)
    .max(4)
    .refine(isUnique, { message: "Coaches must be unique" }),
  squad: z.array(SquadMemberSchema).max(60),
  active: z.boolean(),
});

function validateSquad(team: { squad: SquadMember[] }, ctx: z.RefinementCtx) {
  if (!isUnique(team.squad.map((m) => m.learnerId)))
    issue(ctx, "squad", "Squad members must be unique");
  if (team.squad.filter((m) => m.captain).length > 1)
    issue(ctx, "squad", "A team has at most one captain");
}

export const SportTeamSchema = SportTeamBaseSchema.superRefine(validateSquad);
export type SportTeam = z.infer<typeof SportTeamSchema>;

export const OpponentKindSchema = z.enum(["school", "house", "club"]);
export type OpponentKind = z.infer<typeof OpponentKindSchema>;

export const FixtureStatusSchema = z.enum(["scheduled", "played", "cancelled", "postponed"]);
export type FixtureStatus = z.infer<typeof FixtureStatusSchema>;

export const FixtureOutcomeSchema = z.enum(["win", "draw", "loss"]);
export type FixtureOutcome = z.infer<typeof FixtureOutcomeSchema>;

const ScoreSchema = z.int().min(0).max(999);

const FixtureBaseSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  teamId: IdSchema,
  opponentKind: OpponentKindSchema,
  opponentName: NameSchema,
  /** Set iff the opponent is a house (M64). */
  houseId: IdSchema.nullable(),
  startsAt: UtcDateTimeSchema,
  venue: trimmed(100),
  homeAway: z.enum(["home", "away", "neutral"]),
  /** M64 event, when the fixture is part of one. */
  eventId: IdSchema.nullable(),
  status: FixtureStatusSchema,
  /** Both set iff `played`. */
  ourScore: ScoreSchema.nullable(),
  theirScore: ScoreSchema.nullable(),
  /** Set iff `played`; must match the scores. */
  outcome: FixtureOutcomeSchema.nullable(),
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
});
export const FixtureSchema = FixtureBaseSchema.superRefine((f, ctx) => {
  if ((f.opponentKind === "house") !== (f.houseId !== null))
    issue(ctx, "houseId", "houseId is set iff a house");
  const played = f.status === "played";
  if (
    played !== (f.ourScore !== null) ||
    played !== (f.theirScore !== null) ||
    played !== (f.outcome !== null)
  ) {
    issue(ctx, "outcome", "scores and outcome are set iff played");
  }
  if (f.ourScore !== null && f.theirScore !== null && f.outcome !== null) {
    const expected =
      f.ourScore > f.theirScore ? "win" : f.ourScore < f.theirScore ? "loss" : "draw";
    if (f.outcome !== expected) issue(ctx, "outcome", "outcome does not match the scores");
  }
  if (at(f.updatedAt) < at(f.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
});
export type Fixture = z.infer<typeof FixtureSchema>;

export const ContributionKindSchema = z.enum([
  "goal",
  "point",
  "assist",
  "wicket",
  "run",
  "award",
  "other",
]);
export type ContributionKind = z.infer<typeof ContributionKindSchema>;

/** A learner's contribution in a fixture (append-only). */
export const MatchContributionSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  fixtureId: IdSchema,
  learnerId: IdSchema,
  kind: ContributionKindSchema,
  value: z.int().min(1).max(500),
  minute: z.int().min(0).max(200).nullable(),
});
export type MatchContribution = z.infer<typeof MatchContributionSchema>;

export const TrainingSessionSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  teamId: IdSchema,
  startsAt: UtcDateTimeSchema,
  durationMinutes: z.int().min(15).max(300),
  focus: trimmed(200),
  coachStaffProfileId: IdSchema,
});
export type TrainingSession = z.infer<typeof TrainingSessionSchema>;

export const TrainingAttendanceStatusSchema = z.enum(["present", "absent", "excused", "injured"]);
export type TrainingAttendanceStatus = z.infer<typeof TrainingAttendanceStatusSchema>;

/** Pitch-side mark (L2, append-only; the latest per learner wins). No free text. */
export const TrainingAttendanceSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  sessionId: IdSchema,
  learnerId: IdSchema,
  status: TrainingAttendanceStatusSchema,
  clientId: z.uuid(),
  deviceId: IdSchema.nullable(),
  recordedByStaffProfileId: IdSchema,
  at: UtcDateTimeSchema,
});
export type TrainingAttendance = z.infer<typeof TrainingAttendanceSchema>;

export const FitnessUnitSchema = z.enum(["seconds", "metres", "count", "kg", "cm", "level"]);
export type FitnessUnit = z.infer<typeof FitnessUnitSchema>;

/** Restricted fitness test result (health-like data; sealed by the build, never in AI or rankings). */
export const FitnessRecordSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  learnerId: IdSchema,
  testName: trimmed(60),
  value: z.number().min(0),
  unit: FitnessUnitSchema,
  testedOn: IsoDateSchema,
  notes: trimmed(500).nullable(),
  recordedByStaffProfileId: IdSchema,
  createdAt: UtcDateTimeSchema,
});
export type FitnessRecord = z.infer<typeof FitnessRecordSchema>;

export const SportTeamInputSchema = SportTeamBaseSchema.omit({
  id: true,
  tenantId: true,
  squad: true,
});
export type SportTeamInput = z.infer<typeof SportTeamInputSchema>;
export const SportTeamPatchSchema = SportTeamInputSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
);
export type SportTeamPatch = z.infer<typeof SportTeamPatchSchema>;
export const SquadInputSchema = SportTeamBaseSchema.pick({ squad: true }).superRefine(
  validateSquad,
);
export type SquadInput = z.infer<typeof SquadInputSchema>;
export const FixtureInputSchema = FixtureBaseSchema.pick({
  teamId: true,
  opponentKind: true,
  opponentName: true,
  houseId: true,
  startsAt: true,
  venue: true,
  homeAway: true,
  eventId: true,
}).superRefine((f, ctx) => {
  if ((f.opponentKind === "house") !== (f.houseId !== null))
    issue(ctx, "houseId", "houseId is set iff a house");
});
export type FixtureInput = z.infer<typeof FixtureInputSchema>;
export const FixturePatchSchema = FixtureBaseSchema.pick({ startsAt: true, venue: true })
  .extend({
    status: z.enum(["scheduled", "postponed", "cancelled"]),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0);
export type FixturePatch = z.infer<typeof FixturePatchSchema>;
export const FixtureResultInputSchema = z.strictObject({
  ourScore: ScoreSchema,
  theirScore: ScoreSchema,
});
export type FixtureResultInput = z.infer<typeof FixtureResultInputSchema>;
export const MatchContributionInputSchema = MatchContributionSchema.omit({
  id: true,
  tenantId: true,
  fixtureId: true,
});
export type MatchContributionInput = z.infer<typeof MatchContributionInputSchema>;
export const TrainingSessionInputSchema = TrainingSessionSchema.omit({
  id: true,
  tenantId: true,
  coachStaffProfileId: true,
});
export type TrainingSessionInput = z.infer<typeof TrainingSessionInputSchema>;
export const TrainingAttendanceInputSchema = TrainingAttendanceSchema.omit({
  id: true,
  tenantId: true,
  recordedByStaffProfileId: true,
}).extend({ deviceId: IdSchema });
export type TrainingAttendanceInput = z.infer<typeof TrainingAttendanceInputSchema>;
export const FitnessRecordInputSchema = FitnessRecordSchema.omit({
  id: true,
  tenantId: true,
  recordedByStaffProfileId: true,
  createdAt: true,
});
export type FitnessRecordInput = z.infer<typeof FitnessRecordInputSchema>;
