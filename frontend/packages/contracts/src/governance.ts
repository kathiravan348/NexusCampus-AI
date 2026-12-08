import { z } from "zod";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";

const MAX_MEETING_HOURS = 12;
const MS_PER_HOUR = 60 * 60 * 1000;
const RESOLUTION_NUMBER = /^[A-Z0-9][A-Z0-9/-]{1,30}$/;

const unique = (values: readonly string[]) => new Set(values).size === values.length;

function splitInstant(value: string): [string, string] {
  const [base = "", fraction = ""] = value.slice(0, -1).split(".", 2);
  return [base.padEnd(19, ":00"), fraction];
}

function compareFractions(left: string, right: string): number {
  const precision = Math.max(left.length, right.length);
  const a = left.padEnd(precision, "0");
  const b = right.padEnd(precision, "0");
  return a === b ? 0 : a < b ? -1 : 1;
}

function compareInstants(left: string, right: string): number {
  const [lb, lf] = splitInstant(left);
  const [rb, rf] = splitInstant(right);
  return lb !== rb ? (lb < rb ? -1 : 1) : compareFractions(lf, rf);
}

const atOrAfter = (later: string, earlier: string) => compareInstants(later, earlier) >= 0;

function withinMaxHours(startsAt: string, endsAt: string, hours: number): boolean {
  const [sb, sf] = splitInstant(startsAt);
  const [eb, ef] = splitInstant(endsAt);
  const diffMs = Date.parse(`${eb}Z`) - Date.parse(`${sb}Z`);
  const maxMs = hours * MS_PER_HOUR;
  return diffMs !== maxMs ? diffMs < maxMs : compareFractions(ef, sf) <= 0;
}

const issue = (path: string, message: string) => ({ message, path: [path] });
const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };
const timestampsInOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  atOrAfter(updatedAt, createdAt);
const timestampIssue = issue("updatedAt", "updatedAt is before createdAt");

const endsAfterStarts = (m: { startsAt: string; endsAt: string }) =>
  compareInstants(m.endsAt, m.startsAt) > 0;
const withinMeetingLimit = (m: { startsAt: string; endsAt: string }) =>
  withinMaxHours(m.startsAt, m.endsAt, MAX_MEETING_HOURS);
const passedMatchesVotes = (r: { outcome: string; votesFor: number; votesAgainst: number }) =>
  r.outcome !== "passed" || r.votesFor > r.votesAgainst;
const rejectedMatchesVotes = (r: { outcome: string; votesFor: number; votesAgainst: number }) =>
  r.outcome !== "rejected" || r.votesFor <= r.votesAgainst;

export const GovernanceBodyKindSchema = z.enum([
  "governing_board",
  "academic_senate",
  "committee",
  "sub_committee",
]);
export type GovernanceBodyKind = z.infer<typeof GovernanceBodyKindSchema>;

export const GovernanceMemberRoleSchema = z.enum(["chair", "secretary", "member", "observer"]);
export type GovernanceMemberRole = z.infer<typeof GovernanceMemberRoleSchema>;

export const GovernanceBodyMemberSchema = z.strictObject({
  staffProfileId: IdSchema,
  role: GovernanceMemberRoleSchema,
});
export type GovernanceBodyMember = z.infer<typeof GovernanceBodyMemberSchema>;

const uniqueMembers = (m: readonly GovernanceBodyMember[]) =>
  unique(m.map((x) => x.staffProfileId));
const oneChair = (m: readonly GovernanceBodyMember[]) =>
  m.filter((x) => x.role === "chair").length === 1;

/** Board, senate, committee or sub-committee (M90). `institutionId: null` covers the whole tenant. */
export const GovernanceBodySchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema.nullable(),
    name: NameSchema,
    kind: GovernanceBodyKindSchema,
    parentBodyId: IdSchema.nullable(),
    members: z
      .array(GovernanceBodyMemberSchema)
      .min(1)
      .max(60)
      .refine(uniqueMembers, { message: "members must have unique staffProfileId" })
      .refine(oneChair, { message: "members must include exactly one chair" }),
    quorum: z.int().min(1),
    ...timestamps,
  })
  .refine(
    (b) => (b.parentBodyId !== null) === (b.kind === "sub_committee"),
    issue("parentBodyId", "parentBodyId is set iff kind is sub_committee"),
  )
  .refine(
    (b) => b.quorum <= b.members.filter((m) => m.role !== "observer").length,
    issue("quorum", "quorum cannot exceed non-observer members"),
  )
  .refine(timestampsInOrder, timestampIssue);
export type GovernanceBody = z.infer<typeof GovernanceBodySchema>;

export const GovernanceMeetingStatusSchema = z.enum(["scheduled", "held", "cancelled"]);
export type GovernanceMeetingStatus = z.infer<typeof GovernanceMeetingStatusSchema>;

export const GovernanceAgendaItemSchema = z.strictObject({
  order: z.int().min(1),
  title: NameSchema,
  presenterStaffProfileId: IdSchema.nullable(),
  /** Opaque D126 file ids only — no storage keys or URLs. */
  paperFileIds: z.array(IdSchema).max(10).refine(unique, {
    message: "paperFileIds must be unique",
  }),
});
export type GovernanceAgendaItem = z.infer<typeof GovernanceAgendaItemSchema>;

const GovernanceAgendaSchema = z
  .array(GovernanceAgendaItemSchema)
  .min(1)
  .max(40)
  .refine((items) => items.every((item, index) => item.order === index + 1), {
    message: "agenda orders must be 1..n in array order",
  });
const ResolutionNumberSchema = z.string().regex(RESOLUTION_NUMBER, {
  message: "Must be an uppercase resolution number (A-Z, 0-9, /, -)",
});
const endsAfterIssue = issue("endsAt", "endsAt must be after startsAt");
const maxHoursIssue = issue("endsAt", "endsAt cannot be more than 12 hours after startsAt");
const passedIssue = issue("outcome", "passed requires votesFor > votesAgainst");
const rejectedIssue = issue("outcome", "rejected requires votesFor <= votesAgainst");

const meetingCore = {
  bodyId: IdSchema,
  title: NameSchema,
  startsAt: UtcDateTimeSchema,
  endsAt: UtcDateTimeSchema,
  location: z.string().trim().min(1).max(200).nullable(),
  agenda: GovernanceAgendaSchema,
};

/** Governance meeting and ordered agenda for a body (M90). */
export const GovernanceMeetingSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    ...meetingCore,
    status: GovernanceMeetingStatusSchema,
    /** Opaque D126 file id only — no storage keys or URLs. */
    packFileId: IdSchema.nullable(),
    cancelReason: z.string().trim().min(1).max(300).nullable(),
    ...timestamps,
  })
  .refine(endsAfterStarts, endsAfterIssue)
  .refine(withinMeetingLimit, maxHoursIssue)
  .refine(
    (m) => (m.cancelReason !== null) === (m.status === "cancelled"),
    issue("cancelReason", "cancelReason is set iff status is cancelled"),
  )
  .refine(timestampsInOrder, timestampIssue);
export type GovernanceMeeting = z.infer<typeof GovernanceMeetingSchema>;

export const GovernanceResolutionOutcomeSchema = z.enum(["passed", "rejected", "deferred"]);
export type GovernanceResolutionOutcome = z.infer<typeof GovernanceResolutionOutcomeSchema>;

const resolutionCore = {
  meetingId: IdSchema,
  agendaOrder: z.int().min(1),
  number: ResolutionNumberSchema,
  text: z.string().trim().min(1).max(2000),
  votesFor: z.int().min(0),
  votesAgainst: z.int().min(0),
  abstentions: z.int().min(0),
  outcome: GovernanceResolutionOutcomeSchema,
};

/** Recorded resolution and aggregate vote tally from a governance meeting (M90). */
export const GovernanceResolutionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    ...resolutionCore,
    recordedByStaffProfileId: IdSchema,
    ...timestamps,
  })
  .refine(passedMatchesVotes, passedIssue)
  .refine(rejectedMatchesVotes, rejectedIssue)
  .refine(timestampsInOrder, timestampIssue);
export type GovernanceResolution = z.infer<typeof GovernanceResolutionSchema>;

export const GovernanceMinutesStatusSchema = z.enum(["draft", "approved"]);
export type GovernanceMinutesStatus = z.infer<typeof GovernanceMinutesStatusSchema>;

/**
 * Versioned meeting minutes (M90).
 * Approved minutes are never edited — a correction is a new version (D140 rule 5).
 * `fileId` is an opaque D126 file id only (no storage keys or URLs).
 */
export const GovernanceMinutesSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    meetingId: IdSchema,
    version: z.int().min(1),
    fileId: IdSchema,
    status: GovernanceMinutesStatusSchema,
    approvedByStaffProfileId: IdSchema.nullable(),
    approvedAt: UtcDateTimeSchema.nullable(),
    ...timestamps,
  })
  .refine(
    (m) => (m.approvedByStaffProfileId !== null) === (m.status === "approved"),
    issue("approvedByStaffProfileId", "approvedByStaffProfileId is set iff status is approved"),
  )
  .refine(
    (m) => (m.approvedAt !== null) === (m.status === "approved"),
    issue("approvedAt", "approvedAt is set iff status is approved"),
  )
  .refine(
    (m) => m.approvedAt === null || atOrAfter(m.approvedAt, m.createdAt),
    issue("approvedAt", "approvedAt is before createdAt"),
  )
  .refine(timestampsInOrder, timestampIssue);
export type GovernanceMinutes = z.infer<typeof GovernanceMinutesSchema>;

export const GovernanceMinutesAiSummaryDecisionSchema = z.enum([
  "pending",
  "accepted",
  "edited",
  "rejected",
]);
export type GovernanceMinutesAiSummaryDecision = z.infer<
  typeof GovernanceMinutesAiSummaryDecisionSchema
>;

export const GovernanceMinutesActionItemSchema = z.strictObject({
  text: z.string().trim().min(1).max(300),
  ownerStaffProfileId: IdSchema.nullable(),
  dueOn: IsoDateSchema.nullable(),
});
export type GovernanceMinutesActionItem = z.infer<typeof GovernanceMinutesActionItemSchema>;

/** AI-generated summary of meeting minutes (M90, A-4, A-5); a person decides. */
export const GovernanceMinutesAiSummarySchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    minutesId: IdSchema,
    aiGenerated: z.literal(true),
    summary: z.string().trim().min(1).max(2000),
    actionItems: z.array(GovernanceMinutesActionItemSchema).max(20),
    createdAt: UtcDateTimeSchema,
    decision: GovernanceMinutesAiSummaryDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
  })
  .refine(
    (s) => (s.decidedByStaffProfileId !== null) === (s.decision !== "pending"),
    issue("decidedByStaffProfileId", "decidedByStaffProfileId is set iff decision is not pending"),
  )
  .refine(
    (s) => (s.decidedAt !== null) === (s.decision !== "pending"),
    issue("decidedAt", "decidedAt is set iff decision is not pending"),
  )
  .refine(
    (s) => s.decidedAt === null || atOrAfter(s.decidedAt, s.createdAt),
    issue("decidedAt", "decidedAt is before createdAt"),
  );
export type GovernanceMinutesAiSummary = z.infer<typeof GovernanceMinutesAiSummarySchema>;

export const GovernanceMeetingInputSchema = z
  .strictObject({ clientId: z.uuid(), ...meetingCore })
  .refine(endsAfterStarts, endsAfterIssue)
  .refine(withinMeetingLimit, maxHoursIssue);
export type GovernanceMeetingInput = z.infer<typeof GovernanceMeetingInputSchema>;

export const GovernanceMeetingCancelInputSchema = z.strictObject({
  cancelReason: z.string().trim().min(1).max(300),
});
export type GovernanceMeetingCancelInput = z.infer<typeof GovernanceMeetingCancelInputSchema>;

export const GovernanceResolutionInputSchema = z
  .strictObject({ clientId: z.uuid(), ...resolutionCore })
  .refine(passedMatchesVotes, passedIssue)
  .refine(rejectedMatchesVotes, rejectedIssue);
export type GovernanceResolutionInput = z.infer<typeof GovernanceResolutionInputSchema>;

export const GovernanceAiSummaryDecisionInputSchema = z
  .strictObject({
    decision: z.enum(["accepted", "edited", "rejected"]),
    editedSummary: z.string().trim().min(1).max(2000).nullable(),
  })
  .refine(
    (d) => (d.editedSummary !== null) === (d.decision === "edited"),
    issue("editedSummary", "editedSummary is set iff decision is edited"),
  );
export type GovernanceAiSummaryDecisionInput = z.infer<
  typeof GovernanceAiSummaryDecisionInputSchema
>;
