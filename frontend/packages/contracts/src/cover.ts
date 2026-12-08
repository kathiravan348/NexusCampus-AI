import { z } from "zod";
import { IdSchema, IsoDateSchema, UtcDateTimeSchema } from "./common";

/**
 * M51 substitute & cover contracts (NEX-353, D140): cover requests raised from staff absence,
 * AI cover proposals with reasons (A-4, A-5), the cover log, fairness rules and weekly cover load.
 */

const sortableInstant = (value: string) => {
  const [time = "", fraction = ""] = value.slice(0, -1).split(".");
  return `${time.padEnd(19, ":00")}.${fraction.replace(/0+$/, "")}`;
};
const notBefore = (from: string, to: string) => sortableInstant(to) >= sortableInstant(from);
const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;

const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };
const validTimestampOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  notBefore(createdAt, updatedAt);
const timestampOrderIssue = { message: "updatedAt is before createdAt", path: ["updatedAt"] };

const ClockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, {
  message: "Must be HH:MM (24-hour)",
});

export const CoverPeriodSchema = z
  .strictObject({
    timetableSlotId: IdSchema,
    classGroupId: IdSchema,
    subjectId: IdSchema.nullable(),
    startsAt: ClockTimeSchema,
    endsAt: ClockTimeSchema,
  })
  .refine((p) => p.endsAt > p.startsAt, {
    message: "endsAt must be after startsAt",
    path: ["endsAt"],
  });
export type CoverPeriod = z.infer<typeof CoverPeriodSchema>;

export const CoverRequestStatusSchema = z.enum(["open", "partly_covered", "covered", "cancelled"]);
export type CoverRequestStatus = z.infer<typeof CoverRequestStatusSchema>;

/**
 * Substitute cover request for one absent staff member on one date.
 * Carries no absence reason field so the M49 leave reason never reaches cover (V-2).
 */
export const CoverRequestSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    absentStaffProfileId: IdSchema,
    /** Set when raised from an M49 staff leave request; null when created manually. */
    staffLeaveRequestId: IdSchema.nullable(),
    date: IsoDateSchema,
    periods: z
      .array(CoverPeriodSchema)
      .min(1)
      .max(12)
      .refine((list) => isUnique(list.map((p) => p.timetableSlotId)), {
        message: "period timetableSlotIds must be unique",
      }),
    status: CoverRequestStatusSchema,
    ...timestamps,
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type CoverRequest = z.infer<typeof CoverRequestSchema>;

export const CoverProposalReasonCodeSchema = z.enum([
  "free_period",
  "same_subject",
  "knows_class",
  "low_cover_load",
  "same_campus",
]);
export type CoverProposalReasonCode = z.infer<typeof CoverProposalReasonCodeSchema>;

export const CoverProposalReasonSchema = z.strictObject({
  code: CoverProposalReasonCodeSchema,
  detail: z.string().trim().min(1).max(300),
});
export type CoverProposalReason = z.infer<typeof CoverProposalReasonSchema>;

export const CoverProposalDecisionSchema = z.enum(["pending", "accepted", "overridden"]);
export type CoverProposalDecision = z.infer<typeof CoverProposalDecisionSchema>;

/**
 * AI cover proposal with plain-word reasons and a person's decision (A-4, A-5, D140 rule 2).
 * A proposal never assigns anyone by itself. Server checks that `proposedStaffProfileId`
 * differs from the absent staff member.
 */
export const CoverProposalSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    coverRequestId: IdSchema,
    timetableSlotId: IdSchema,
    proposedStaffProfileId: IdSchema,
    /** Always labelled as AI output (AGENTS §7). */
    aiGenerated: z.literal(true),
    rank: z.int().min(1).max(5),
    reasons: z
      .array(CoverProposalReasonSchema)
      .min(1)
      .max(6)
      .refine((list) => isUnique(list.map((r) => r.code)), {
        message: "reason codes must be unique",
      }),
    createdAt: UtcDateTimeSchema,
    decision: CoverProposalDecisionSchema,
    chosenStaffProfileId: IdSchema.nullable(),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
  })
  .refine((p) => (p.decision === "overridden") === (p.chosenStaffProfileId !== null), {
    message: "chosenStaffProfileId is required iff decision is overridden",
    path: ["chosenStaffProfileId"],
  })
  .refine((p) => (p.decision !== "pending") === (p.decidedByStaffProfileId !== null), {
    message: "decidedByStaffProfileId is required iff decision is not pending",
    path: ["decidedByStaffProfileId"],
  })
  .refine((p) => (p.decision !== "pending") === (p.decidedAt !== null), {
    message: "decidedAt is required iff decision is not pending",
    path: ["decidedAt"],
  })
  .refine((p) => p.decidedAt === null || notBefore(p.createdAt, p.decidedAt), {
    message: "decidedAt is before createdAt",
    path: ["decidedAt"],
  });
export type CoverProposal = z.infer<typeof CoverProposalSchema>;

export const CoverAssignmentSourceSchema = z.enum(["proposal", "manual"]);
export type CoverAssignmentSource = z.infer<typeof CoverAssignmentSourceSchema>;

export const CoverAssignmentStatusSchema = z.enum(["assigned", "done", "cancelled", "missed"]);
export type CoverAssignmentStatus = z.infer<typeof CoverAssignmentStatusSchema>;

/** Cover log entry recording the confirmed substitute assigned by a person. */
export const CoverAssignmentSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    coverRequestId: IdSchema,
    timetableSlotId: IdSchema,
    coverStaffProfileId: IdSchema,
    assignedByStaffProfileId: IdSchema,
    source: CoverAssignmentSourceSchema,
    coverProposalId: IdSchema.nullable(),
    status: CoverAssignmentStatusSchema,
    notifiedAt: UtcDateTimeSchema.nullable(),
    ...timestamps,
  })
  .refine((a) => (a.source === "proposal") === (a.coverProposalId !== null), {
    message: "coverProposalId is required iff source is proposal",
    path: ["coverProposalId"],
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type CoverAssignment = z.infer<typeof CoverAssignmentSchema>;

/** Institution-level fairness limits for cover allocation. */
export const CoverFairnessRuleSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    maxCoversPerWeek: z.int().min(0).max(20),
    maxCoversPerDay: z.int().min(0).max(6),
    protectedFreePeriodsPerDay: z.int().min(0).max(4),
    excludeStaffProfileIds: z
      .array(IdSchema)
      .max(200)
      .refine(isUnique, { message: "excludeStaffProfileIds must be unique" }),
    active: z.boolean(),
    effectiveFrom: IsoDateSchema,
    ...timestamps,
  })
  .refine((r) => r.maxCoversPerDay <= r.maxCoversPerWeek, {
    message: "maxCoversPerDay exceeds maxCoversPerWeek",
    path: ["maxCoversPerDay"],
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type CoverFairnessRule = z.infer<typeof CoverFairnessRuleSchema>;

/** Computed weekly cover load for one staff member, read only. */
export const CoverLoadSchema = z.strictObject({
  tenantId: IdSchema,
  staffProfileId: IdSchema,
  weekStart: IsoDateSchema,
  covers: z.int().min(0),
  minutes: z.int().min(0),
});
export type CoverLoad = z.infer<typeof CoverLoadSchema>;

/** Input for overriding an AI cover proposal with a manager-chosen substitute (M51). */
export const CoverOverrideInputSchema = z.strictObject({
  chosenStaffProfileId: IdSchema,
});
export type CoverOverrideInput = z.infer<typeof CoverOverrideInputSchema>;

/** Input for manually assigning a substitute to a period on a cover request (M51). */
export const CoverManualAssignInputSchema = z.strictObject({
  coverRequestId: IdSchema,
  timetableSlotId: IdSchema,
  coverStaffProfileId: IdSchema,
});
export type CoverManualAssignInput = z.infer<typeof CoverManualAssignInputSchema>;
