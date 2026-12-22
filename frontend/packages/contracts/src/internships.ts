import { z } from "zod";
import {
  CurrencyCodeSchema,
  EmailSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  NameSchema,
  UtcDateTimeSchema,
} from "./common";

/**
 * M68 internships & apprenticeships contracts (NEX-508, D192 rule 7): an internship at a host organisation with a
 * workplace supervisor and a faculty mentor, weekly logbook entries the learner writes offline (L2), hours the
 * supervisor approves, employer reviews at mid-point and end, and AI logbook summaries a person accepts (A-3…A-5).
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;

export const InternshipKindSchema = z.enum(["internship", "apprenticeship", "industrial_training"]);
export type InternshipKind = z.infer<typeof InternshipKindSchema>;

export const InternshipStatusSchema = z.enum(["planned", "active", "completed", "terminated"]);
export type InternshipStatus = z.infer<typeof InternshipStatusSchema>;

export const InternshipSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    kind: InternshipKindSchema,
    hostName: NameSchema,
    /** The M67 recruiter when the host is one. */
    recruiterId: IdSchema.nullable(),
    role: trimmed(80),
    supervisorName: NameSchema,
    supervisorEmail: EmailSchema,
    mentorStaffProfileId: IdSchema,
    startsOn: IsoDateSchema,
    endsOn: IsoDateSchema,
    requiredHours: z.int().min(1).max(4000),
    credits: z.number().min(0).max(60).multipleOf(0.5).nullable(),
    stipendMonthly: MinorUnitsSchema.min(0).nullable(),
    /** Set together with `stipendMonthly`. */
    currency: CurrencyCodeSchema.nullable(),
    status: InternshipStatusSchema,
    /** Set iff `terminated`. */
    terminatedReason: trimmed(300).nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((i, ctx) => {
    if (i.endsOn < i.startsOn) issue(ctx, "endsOn", "endsOn is before startsOn");
    if ((i.stipendMonthly === null) !== (i.currency === null)) {
      issue(ctx, "currency", "stipendMonthly and currency are set together");
    }
    if ((i.status === "terminated") !== (i.terminatedReason !== null)) {
      issue(ctx, "terminatedReason", "terminatedReason is set iff terminated");
    }
    if (at(i.updatedAt) < at(i.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
  });
export type Internship = z.infer<typeof InternshipSchema>;

/** Logbook hours of one internship; draft and returned weeks are in neither sum. */
export const InternshipHoursSchema = z.strictObject({
  internshipId: IdSchema,
  requiredHours: InternshipSchema.shape.requiredHours,
  approvedHours: z.number().min(0).multipleOf(0.25),
  submittedHours: z.number().min(0).multipleOf(0.25),
});
export type InternshipHours = z.infer<typeof InternshipHoursSchema>;

export const LogbookEntryStatusSchema = z.enum(["draft", "submitted", "approved", "returned"]);
export type LogbookEntryStatus = z.infer<typeof LogbookEntryStatusSchema>;

/** One week of the learner's logbook (L2: written offline, synced with `clientId`). */
export const LogbookEntrySchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    internshipId: IdSchema,
    /** A Monday (server check). */
    weekStarting: IsoDateSchema,
    tasks: trimmed(2000),
    learning: trimmed(2000),
    hours: z.number().min(0).max(80).multipleOf(0.25),
    status: LogbookEntryStatusSchema,
    /** Required when `returned`. */
    supervisorComment: trimmed(500).nullable(),
    /** Set iff `approved`. */
    approvedAt: UtcDateTimeSchema.nullable(),
    clientId: z.uuid(),
    deviceId: IdSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((e, ctx) => {
    if (e.status === "returned" && e.supervisorComment === null) {
      issue(ctx, "supervisorComment", "A returned week needs the supervisor's comment");
    }
    if ((e.status === "approved") !== (e.approvedAt !== null)) {
      issue(ctx, "approvedAt", "approvedAt is set iff approved");
    }
    if (at(e.updatedAt) < at(e.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
  });
export type LogbookEntry = z.infer<typeof LogbookEntrySchema>;

export const EmployerReviewStageSchema = z.enum(["mid", "final"]);
export type EmployerReviewStage = z.infer<typeof EmployerReviewStageSchema>;

export const EmployerReviewChannelSchema = z.enum(["portal_link", "mentor_entry"]);
export type EmployerReviewChannel = z.infer<typeof EmployerReviewChannelSchema>;

export const EmployerRatingSchema = z.strictObject({
  criterion: trimmed(60),
  score: z.int().min(1).max(5),
});
export type EmployerRating = z.infer<typeof EmployerRatingSchema>;

export const EmployerReviewSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    internshipId: IdSchema,
    stage: EmployerReviewStageSchema,
    ratings: z.array(EmployerRatingSchema).min(1).max(8),
    comments: trimmed(2000).nullable(),
    recommendHire: z.boolean().nullable(),
    submittedVia: EmployerReviewChannelSchema,
    submittedAt: UtcDateTimeSchema,
  })
  .refine((r) => isUnique(r.ratings.map((rating) => rating.criterion)), {
    message: "Criteria must be unique",
    path: ["ratings"],
  });
export type EmployerReview = z.infer<typeof EmployerReviewSchema>;

export const LogbookSummaryDecisionSchema = z.enum(["pending", "accepted", "edited", "rejected"]);
export type LogbookSummaryDecision = z.infer<typeof LogbookSummaryDecisionSchema>;

/** AI summary of logbook weeks to help the mentor read; it never grades the learner. A person decides. */
export const LogbookSummarySchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    internshipId: IdSchema,
    aiGenerated: z.literal(true),
    fromWeek: IsoDateSchema,
    toWeek: IsoDateSchema,
    summary: trimmed(2000),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: LogbookSummaryDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((s, ctx) => {
    if (s.toWeek < s.fromWeek) issue(ctx, "toWeek", "toWeek is before fromWeek");
    const decided = s.decision !== "pending";
    if (decided !== (s.decidedByStaffProfileId !== null) || decided !== (s.decidedAt !== null)) {
      issue(ctx, "decidedAt", "decider and decidedAt are set iff the summary is decided");
    }
    if (s.decidedAt !== null && at(s.decidedAt) < at(s.createdAt)) {
      issue(ctx, "decidedAt", "decidedAt is before createdAt");
    }
  });
export type LogbookSummary = z.infer<typeof LogbookSummarySchema>;

export const InternshipInputSchema = z
  .strictObject(InternshipSchema.shape)
  .omit({
    id: true,
    tenantId: true,
    status: true,
    terminatedReason: true,
    createdAt: true,
    updatedAt: true,
  })
  .superRefine((i, ctx) => {
    if (i.endsOn < i.startsOn) issue(ctx, "endsOn", "endsOn is before startsOn");
    if ((i.stipendMonthly === null) !== (i.currency === null)) {
      issue(ctx, "currency", "stipendMonthly and currency are set together");
    }
  });
export type InternshipInput = z.infer<typeof InternshipInputSchema>;

export const InternshipPatchSchema = z
  .strictObject(InternshipInputSchema.shape)
  .omit({ learnerId: true })
  .extend({
    status: InternshipStatusSchema,
    terminatedReason: InternshipSchema.shape.terminatedReason,
  })
  .partial()
  .superRefine((i, ctx) => {
    if (Object.keys(i).length === 0) issue(ctx, "body", "At least one field is required");
    if (i.status === "terminated" && !i.terminatedReason) {
      issue(ctx, "terminatedReason", "A termination reason is required");
    }
  });
export type InternshipPatch = z.infer<typeof InternshipPatchSchema>;

export const LogbookWeekInputSchema = z.strictObject({
  ...z.strictObject(LogbookEntrySchema.shape).pick({
    internshipId: true,
    weekStarting: true,
    tasks: true,
    learning: true,
    hours: true,
    clientId: true,
  }).shape,
  deviceId: IdSchema,
  submit: z.boolean(),
});
export type LogbookWeekInput = z.infer<typeof LogbookWeekInputSchema>;

export const LogbookReturnInputSchema = z.strictObject({ supervisorComment: trimmed(500) });
export type LogbookReturnInput = z.infer<typeof LogbookReturnInputSchema>;

export const EmployerReviewInputSchema = z
  .strictObject(EmployerReviewSchema.shape)
  .pick({ stage: true, ratings: true, comments: true, recommendHire: true })
  .refine((r) => isUnique(r.ratings.map((rating) => rating.criterion)), {
    message: "Criteria must be unique",
    path: ["ratings"],
  });
export type EmployerReviewInput = z.infer<typeof EmployerReviewInputSchema>;

export const LogbookSummaryDecisionInputSchema = z
  .strictObject({
    decision: z.enum(["accepted", "edited", "rejected"]),
    summary: trimmed(2000).optional(),
  })
  .refine((s) => (s.decision === "edited") === (s.summary !== undefined), {
    message: "Summary is required iff edited",
    path: ["summary"],
  });
export type LogbookSummaryDecisionInput = z.infer<typeof LogbookSummaryDecisionInputSchema>;
