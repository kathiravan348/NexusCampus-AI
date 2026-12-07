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
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function compareInstants(left: string, right: string): number {
  const [leftBase, leftFraction] = splitInstant(left);
  const [rightBase, rightFraction] = splitInstant(right);
  if (leftBase !== rightBase) return leftBase < rightBase ? -1 : 1;
  return compareFractions(leftFraction, rightFraction);
}

function atOrAfter(later: string, earlier: string): boolean {
  return compareInstants(later, earlier) >= 0;
}

function withinMaxHours(startsAt: string, endsAt: string, hours: number): boolean {
  const [startBase, startFraction] = splitInstant(startsAt);
  const [endBase, endFraction] = splitInstant(endsAt);
  const diffMs = Date.parse(`${endBase}Z`) - Date.parse(`${startBase}Z`);
  const maxMs = hours * MS_PER_HOUR;
  if (diffMs < maxMs) return true;
  if (diffMs > maxMs) return false;
  return compareFractions(endFraction, startFraction) <= 0;
}

const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };
const timestampsInOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  atOrAfter(updatedAt, createdAt);
const timestampIssue = { message: "updatedAt is before createdAt", path: ["updatedAt"] };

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
      .refine((members) => unique(members.map((member) => member.staffProfileId)), {
        message: "members must have unique staffProfileId",
      })
      .refine((members) => members.filter((member) => member.role === "chair").length === 1, {
        message: "members must include exactly one chair",
      }),
    quorum: z.int().min(1),
    ...timestamps,
  })
  .refine((body) => (body.parentBodyId !== null) === (body.kind === "sub_committee"), {
    message: "parentBodyId is set iff kind is sub_committee",
    path: ["parentBodyId"],
  })
  .refine(
    (body) => body.quorum <= body.members.filter((member) => member.role !== "observer").length,
    {
      message: "quorum cannot exceed non-observer members",
      path: ["quorum"],
    },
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

/** Governance meeting and ordered agenda for a body (M90). */
export const GovernanceMeetingSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    bodyId: IdSchema,
    title: NameSchema,
    startsAt: UtcDateTimeSchema,
    endsAt: UtcDateTimeSchema,
    location: z.string().trim().min(1).max(200).nullable(),
    status: GovernanceMeetingStatusSchema,
    agenda: z
      .array(GovernanceAgendaItemSchema)
      .min(1)
      .max(40)
      .refine((items) => items.every((item, index) => item.order === index + 1), {
        message: "agenda orders must be 1..n in array order",
      }),
    /** Opaque D126 file id only — no storage keys or URLs. */
    packFileId: IdSchema.nullable(),
    cancelReason: z.string().trim().min(1).max(300).nullable(),
    ...timestamps,
  })
  .refine((meeting) => compareInstants(meeting.endsAt, meeting.startsAt) > 0, {
    message: "endsAt must be after startsAt",
    path: ["endsAt"],
  })
  .refine((meeting) => withinMaxHours(meeting.startsAt, meeting.endsAt, MAX_MEETING_HOURS), {
    message: "endsAt cannot be more than 12 hours after startsAt",
    path: ["endsAt"],
  })
  .refine((meeting) => (meeting.cancelReason !== null) === (meeting.status === "cancelled"), {
    message: "cancelReason is set iff status is cancelled",
    path: ["cancelReason"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type GovernanceMeeting = z.infer<typeof GovernanceMeetingSchema>;

export const GovernanceResolutionOutcomeSchema = z.enum(["passed", "rejected", "deferred"]);
export type GovernanceResolutionOutcome = z.infer<typeof GovernanceResolutionOutcomeSchema>;

/** Recorded resolution and aggregate vote tally from a governance meeting (M90). */
export const GovernanceResolutionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    meetingId: IdSchema,
    agendaOrder: z.int().min(1),
    number: z.string().regex(RESOLUTION_NUMBER, {
      message: "Must be an uppercase resolution number (A-Z, 0-9, /, -)",
    }),
    text: z.string().trim().min(1).max(2000),
    votesFor: z.int().min(0),
    votesAgainst: z.int().min(0),
    abstentions: z.int().min(0),
    outcome: GovernanceResolutionOutcomeSchema,
    recordedByStaffProfileId: IdSchema,
    ...timestamps,
  })
  .refine(
    (resolution) =>
      resolution.outcome !== "passed" || resolution.votesFor > resolution.votesAgainst,
    {
      message: "passed requires votesFor > votesAgainst",
      path: ["outcome"],
    },
  )
  .refine(
    (resolution) =>
      resolution.outcome !== "rejected" || resolution.votesFor <= resolution.votesAgainst,
    {
      message: "rejected requires votesFor <= votesAgainst",
      path: ["outcome"],
    },
  )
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
    (minutes) => (minutes.approvedByStaffProfileId !== null) === (minutes.status === "approved"),
    {
      message: "approvedByStaffProfileId is set iff status is approved",
      path: ["approvedByStaffProfileId"],
    },
  )
  .refine((minutes) => (minutes.approvedAt !== null) === (minutes.status === "approved"), {
    message: "approvedAt is set iff status is approved",
    path: ["approvedAt"],
  })
  .refine(
    (minutes) => minutes.approvedAt === null || atOrAfter(minutes.approvedAt, minutes.createdAt),
    {
      message: "approvedAt is before createdAt",
      path: ["approvedAt"],
    },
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

/**
 * AI-generated summary of meeting minutes (M90, A-4, A-5).
 * A person decides; a summary never approves minutes or assigns an action by itself.
 */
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
    (summary) => (summary.decidedByStaffProfileId !== null) === (summary.decision !== "pending"),
    {
      message: "decidedByStaffProfileId is set iff decision is not pending",
      path: ["decidedByStaffProfileId"],
    },
  )
  .refine((summary) => (summary.decidedAt !== null) === (summary.decision !== "pending"), {
    message: "decidedAt is set iff decision is not pending",
    path: ["decidedAt"],
  })
  .refine(
    (summary) => summary.decidedAt === null || atOrAfter(summary.decidedAt, summary.createdAt),
    {
      message: "decidedAt is before createdAt",
      path: ["decidedAt"],
    },
  );
export type GovernanceMinutesAiSummary = z.infer<typeof GovernanceMinutesAiSummarySchema>;
