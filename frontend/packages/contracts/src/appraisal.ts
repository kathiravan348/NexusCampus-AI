import { z } from "zod";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";

const gte = (later: string, earlier: string) => Date.parse(later) >= Date.parse(earlier);
const gt = (later: string, earlier: string) => Date.parse(later) > Date.parse(earlier);
const between = (d: string, from: string, to: string) => gte(d, from) && gte(to, d);
const unique = (values: readonly string[]) => new Set(values).size === values.length;

const ShortTextSchema = z.string().trim().min(1).max(200);
const CommentsSchema = z.string().trim().max(4000).nullable();

const timestamps = {
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
};
const validOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  gte(updatedAt, createdAt);
const orderIssue = {
  message: "updatedAt is before createdAt",
  path: ["updatedAt"],
};

export const StaffGoalStatusSchema = z.enum([
  "draft",
  "agreed",
  "achieved",
  "partly_achieved",
  "not_achieved",
  "dropped",
]);
export type StaffGoalStatus = z.infer<typeof StaffGoalStatusSchema>;

/** An individual staff goal, optionally linked to an appraisal cycle. */
export const StaffGoalSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    staffEmploymentId: IdSchema,
    appraisalCycleId: IdSchema.nullable(),
    title: ShortTextSchema,
    dueOn: IsoDateSchema.nullable(),
    status: StaffGoalStatusSchema,
    ...timestamps,
  })
  .refine(validOrder, orderIssue);
export type StaffGoal = z.infer<typeof StaffGoalSchema>;

export const StaffObservationStatusSchema = z.enum(["draft", "shared", "acknowledged"]);
export type StaffObservationStatus = z.infer<typeof StaffObservationStatusSchema>;

export const StaffObservationRatingSchema = z.strictObject({
  criterion: ShortTextSchema,
  score: z.int().min(1).max(4),
});
export type StaffObservationRating = z.infer<typeof StaffObservationRatingSchema>;

/**
 * A peer or line-manager lesson/practice observation (M50).
 * Observation comments are personal data, never logged, and sealed by the build (D140 rule 3, V-2).
 * No recording, video or emotion field exists (V-7).
 */
export const StaffObservationSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    observedStaffProfileId: IdSchema,
    observerStaffProfileId: IdSchema,
    classGroupId: IdSchema.nullable(),
    observedAt: UtcDateTimeSchema,
    focus: ShortTextSchema,
    ratings: z.array(StaffObservationRatingSchema).max(20),
    /** Personal data, never logged, sealed by the build (D140 rule 3, V-2). */
    comments: CommentsSchema,
    status: StaffObservationStatusSchema,
    sharedAt: UtcDateTimeSchema.nullable(),
    acknowledgedAt: UtcDateTimeSchema.nullable(),
    ...timestamps,
  })
  .refine((o) => o.observerStaffProfileId !== o.observedStaffProfileId, {
    message: "observerStaffProfileId cannot equal observedStaffProfileId",
    path: ["observerStaffProfileId"],
  })
  .refine((o) => unique(o.ratings.map((r) => r.criterion)), {
    message: "ratings must have unique criteria",
    path: ["ratings"],
  })
  .refine((o) => (o.status !== "draft") === (o.sharedAt !== null), {
    message: "sharedAt is set iff status is not draft",
    path: ["sharedAt"],
  })
  .refine((o) => (o.status === "acknowledged") === (o.acknowledgedAt !== null), {
    message: "acknowledgedAt is set iff status is acknowledged",
    path: ["acknowledgedAt"],
  })
  .refine(
    (o) => o.acknowledgedAt === null || o.sharedAt === null || gte(o.acknowledgedAt, o.sharedAt),
    {
      message: "acknowledgedAt is before sharedAt",
      path: ["acknowledgedAt"],
    },
  )
  .refine(validOrder, orderIssue);
export type StaffObservation = z.infer<typeof StaffObservationSchema>;

export const AppraisalCycleStatusSchema = z.enum(["planned", "open", "closed"]);
export type AppraisalCycleStatus = z.infer<typeof AppraisalCycleStatusSchema>;

/** An institution-scoped appraisal period with self- and manager-review due dates. */
export const AppraisalCycleSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    name: NameSchema,
    startsOn: IsoDateSchema,
    endsOn: IsoDateSchema,
    selfReviewDueOn: IsoDateSchema,
    managerReviewDueOn: IsoDateSchema,
    status: AppraisalCycleStatusSchema,
    ...timestamps,
  })
  .refine((c) => gt(c.endsOn, c.startsOn), {
    message: "endsOn must be after startsOn",
    path: ["endsOn"],
  })
  .refine((c) => between(c.selfReviewDueOn, c.startsOn, c.endsOn), {
    message: "selfReviewDueOn must be within [startsOn, endsOn]",
    path: ["selfReviewDueOn"],
  })
  .refine((c) => between(c.managerReviewDueOn, c.startsOn, c.endsOn), {
    message: "managerReviewDueOn must be within [startsOn, endsOn]",
    path: ["managerReviewDueOn"],
  })
  .refine((c) => gte(c.managerReviewDueOn, c.selfReviewDueOn), {
    message: "managerReviewDueOn is before selfReviewDueOn",
    path: ["managerReviewDueOn"],
  })
  .refine(validOrder, orderIssue);
export type AppraisalCycle = z.infer<typeof AppraisalCycleSchema>;

export const AppraisalReviewStatusSchema = z.enum([
  "not_started",
  "self_review",
  "manager_review",
  "completed",
  "signed_off",
]);
export type AppraisalReviewStatus = z.infer<typeof AppraisalReviewStatusSchema>;

const isReviewDone = (s: AppraisalReviewStatus) => s === "completed" || s === "signed_off";

/**
 * One staff member's appraisal review in a cycle.
 * Review comments are personal data, never logged, and sealed by the build (D140 rule 3, V-2).
 */
export const AppraisalReviewSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    appraisalCycleId: IdSchema,
    staffEmploymentId: IdSchema,
    reviewerStaffProfileId: IdSchema,
    /** Personal data, never logged, sealed by the build (D140 rule 3, V-2). */
    selfComments: CommentsSchema,
    /** Personal data, never logged, sealed by the build (D140 rule 3, V-2). */
    managerComments: CommentsSchema,
    overallRating: z.int().min(1).max(5).nullable(),
    status: AppraisalReviewStatusSchema,
    completedAt: UtcDateTimeSchema.nullable(),
    signedOffAt: UtcDateTimeSchema.nullable(),
    ...timestamps,
  })
  .refine((r) => !isReviewDone(r.status) || r.overallRating !== null, {
    message: "overallRating is required when status is completed or signed_off",
    path: ["overallRating"],
  })
  .refine((r) => isReviewDone(r.status) === (r.completedAt !== null), {
    message: "completedAt is set iff status is completed or signed_off",
    path: ["completedAt"],
  })
  .refine((r) => (r.status === "signed_off") === (r.signedOffAt !== null), {
    message: "signedOffAt is set iff status is signed_off",
    path: ["signedOffAt"],
  })
  .refine(
    (r) => r.signedOffAt === null || r.completedAt === null || gte(r.signedOffAt, r.completedAt),
    {
      message: "signedOffAt is before completedAt",
      path: ["signedOffAt"],
    },
  )
  .refine(validOrder, orderIssue);
export type AppraisalReview = z.infer<typeof AppraisalReviewSchema>;

export const PdCourseModeSchema = z.enum(["in_person", "online", "blended"]);
export type PdCourseMode = z.infer<typeof PdCourseModeSchema>;

/** A professional development course offered to staff. */
export const PdCourseSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    title: NameSchema,
    provider: ShortTextSchema,
    mode: PdCourseModeSchema,
    hours: z.int().min(1).max(1000),
    startsOn: IsoDateSchema.nullable(),
    endsOn: IsoDateSchema.nullable(),
    ...timestamps,
  })
  .refine((c) => c.startsOn === null || c.endsOn === null || gte(c.endsOn, c.startsOn), {
    message: "endsOn is before startsOn",
    path: ["endsOn"],
  })
  .refine(validOrder, orderIssue);
export type PdCourse = z.infer<typeof PdCourseSchema>;

/**
 * A staff member's professional certification.
 * `certificateFileId` is a D126 file id only — no storage key or URL (D140 rule 6).
 */
export const StaffCertificationSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    staffProfileId: IdSchema,
    name: NameSchema,
    issuer: ShortTextSchema,
    issuedOn: IsoDateSchema,
    expiresOn: IsoDateSchema.nullable(),
    pdCourseId: IdSchema.nullable(),
    /** D126 file id only — no storage key or URL (D140 rule 6). */
    certificateFileId: IdSchema.nullable(),
    ...timestamps,
  })
  .refine((c) => c.expiresOn === null || gt(c.expiresOn, c.issuedOn), {
    message: "expiresOn must be after issuedOn",
    path: ["expiresOn"],
  })
  .refine(validOrder, orderIssue);
export type StaffCertification = z.infer<typeof StaffCertificationSchema>;

export const AppraisalAiSuggestionKindSchema = z.enum(["observation_summary", "pd_suggestion"]);
export type AppraisalAiSuggestionKind = z.infer<typeof AppraisalAiSuggestionKindSchema>;

export const AppraisalAiSuggestionDecisionSchema = z.enum([
  "pending",
  "accepted",
  "edited",
  "rejected",
]);
export type AppraisalAiSuggestionDecision = z.infer<typeof AppraisalAiSuggestionDecisionSchema>;

/**
 * AI-generated observation summary or PD suggestion with plain-words reasons and a person's
 * decision. A suggestion never changes a rating, goal or review by itself (D140 rule 2, A-4, A-5).
 */
export const AppraisalAiSuggestionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    kind: AppraisalAiSuggestionKindSchema,
    observationId: IdSchema.nullable(),
    appraisalReviewId: IdSchema.nullable(),
    /** Always labelled as AI output (AGENTS §7). */
    aiGenerated: z.literal(true),
    text: z.string().trim().min(1).max(2000),
    suggestedPdCourseIds: z.array(IdSchema).max(5),
    reasons: z.array(z.string().trim().min(1).max(500)).min(1).max(10),
    createdAt: UtcDateTimeSchema,
    decision: AppraisalAiSuggestionDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
  })
  .refine((s) => (s.kind === "observation_summary") === (s.observationId !== null), {
    message: "observationId is set iff kind is observation_summary",
    path: ["observationId"],
  })
  .refine((s) => (s.kind === "pd_suggestion") === (s.appraisalReviewId !== null), {
    message: "appraisalReviewId is set iff kind is pd_suggestion",
    path: ["appraisalReviewId"],
  })
  .refine((s) => unique(s.suggestedPdCourseIds), {
    message: "suggestedPdCourseIds must be unique",
    path: ["suggestedPdCourseIds"],
  })
  .refine((s) => s.kind === "pd_suggestion" || s.suggestedPdCourseIds.length === 0, {
    message: "suggestedPdCourseIds must be empty unless kind is pd_suggestion",
    path: ["suggestedPdCourseIds"],
  })
  .refine((s) => (s.decision !== "pending") === (s.decidedByStaffProfileId !== null), {
    message: "decidedByStaffProfileId is set iff decision is not pending",
    path: ["decidedByStaffProfileId"],
  })
  .refine((s) => (s.decision !== "pending") === (s.decidedAt !== null), {
    message: "decidedAt is set iff decision is not pending",
    path: ["decidedAt"],
  })
  .refine((s) => s.decidedAt === null || gte(s.decidedAt, s.createdAt), {
    message: "decidedAt is before createdAt",
    path: ["decidedAt"],
  });
export type AppraisalAiSuggestion = z.infer<typeof AppraisalAiSuggestionSchema>;
