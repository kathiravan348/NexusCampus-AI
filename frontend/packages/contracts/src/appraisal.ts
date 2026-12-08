import { z } from "zod";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";

const gte = (later: string, earlier: string) => Date.parse(later) >= Date.parse(earlier);
const gt = (later: string, earlier: string) => Date.parse(later) > Date.parse(earlier);
const between = (d: string, from: string, to: string) => gte(d, from) && gte(to, d);
const unique = (values: readonly string[]) => new Set(values).size === values.length;
const ShortTextSchema = z.string().trim().min(1).max(200);
const CommentsSchema = z.string().trim().max(4000).nullable();
const ReviewCommentsSchema = z.string().trim().min(1).max(4000);
const OverallRatingSchema = z.int().min(1).max(5);
const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };
const validOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  gte(updatedAt, createdAt);
const issue = (field: string, message: string) => ({ message, path: [field] });
const orderIssue = issue("updatedAt", "updatedAt is before createdAt");

export const StaffGoalStatusSchema = z.enum([
  "draft",
  "agreed",
  "achieved",
  "partly_achieved",
  "not_achieved",
  "dropped",
]);
export type StaffGoalStatus = z.infer<typeof StaffGoalStatusSchema>;

const goalFields = {
  staffEmploymentId: IdSchema,
  appraisalCycleId: IdSchema.nullable(),
  title: ShortTextSchema,
  dueOn: IsoDateSchema.nullable(),
};
export const StaffGoalInputSchema = z.strictObject(goalFields);
export type StaffGoalInput = z.infer<typeof StaffGoalInputSchema>;
export const StaffGoalStatusInputSchema = z.strictObject({
  status: StaffGoalStatusSchema.exclude(["draft"]),
});
export type StaffGoalStatusInput = z.infer<typeof StaffGoalStatusInputSchema>;
/** An individual staff goal, optionally linked to an appraisal cycle. */
export const StaffGoalSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    ...goalFields,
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

const observationFields = {
  classGroupId: IdSchema.nullable(),
  observedAt: UtcDateTimeSchema,
  focus: ShortTextSchema,
  ratings: z.array(StaffObservationRatingSchema).max(20),
  /** Personal data, never logged, sealed by the build (D140 rule 3, V-2). */
  comments: CommentsSchema,
};
const uniqueCriteria = ({ ratings }: { ratings: StaffObservationRating[] }) =>
  unique(ratings.map((rating) => rating.criterion));
const criteriaIssue = issue("ratings", "ratings must have unique criteria");
export const StaffObservationInputSchema = z
  .strictObject({ observedStaffProfileId: IdSchema, ...observationFields })
  .refine(uniqueCriteria, criteriaIssue);
export type StaffObservationInput = z.infer<typeof StaffObservationInputSchema>;

/** A peer or line-manager observation with no recording, video or emotion fields (V-7). */
export const StaffObservationSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    observedStaffProfileId: IdSchema,
    observerStaffProfileId: IdSchema,
    ...observationFields,
    status: StaffObservationStatusSchema,
    sharedAt: UtcDateTimeSchema.nullable(),
    acknowledgedAt: UtcDateTimeSchema.nullable(),
    ...timestamps,
  })
  .refine(
    (o) => o.observerStaffProfileId !== o.observedStaffProfileId,
    issue("observerStaffProfileId", "observerStaffProfileId cannot equal observedStaffProfileId"),
  )
  .refine(uniqueCriteria, criteriaIssue)
  .refine(
    (o) => (o.status !== "draft") === (o.sharedAt !== null),
    issue("sharedAt", "sharedAt is set iff status is not draft"),
  )
  .refine(
    (o) => (o.status === "acknowledged") === (o.acknowledgedAt !== null),
    issue("acknowledgedAt", "acknowledgedAt is set iff status is acknowledged"),
  )
  .refine(
    (o) => o.acknowledgedAt === null || o.sharedAt === null || gte(o.acknowledgedAt, o.sharedAt),
    issue("acknowledgedAt", "acknowledgedAt is before sharedAt"),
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
  .refine((c) => gt(c.endsOn, c.startsOn), issue("endsOn", "endsOn must be after startsOn"))
  .refine(
    (c) => between(c.selfReviewDueOn, c.startsOn, c.endsOn),
    issue("selfReviewDueOn", "selfReviewDueOn must be within [startsOn, endsOn]"),
  )
  .refine(
    (c) => between(c.managerReviewDueOn, c.startsOn, c.endsOn),
    issue("managerReviewDueOn", "managerReviewDueOn must be within [startsOn, endsOn]"),
  )
  .refine(
    (c) => gte(c.managerReviewDueOn, c.selfReviewDueOn),
    issue("managerReviewDueOn", "managerReviewDueOn is before selfReviewDueOn"),
  )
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
export const SelfReviewInputSchema = z.strictObject({ comments: ReviewCommentsSchema });
export type SelfReviewInput = z.infer<typeof SelfReviewInputSchema>;
export const ManagerReviewInputSchema = SelfReviewInputSchema.extend({
  overallRating: OverallRatingSchema,
});
export type ManagerReviewInput = z.infer<typeof ManagerReviewInputSchema>;

/** A staff appraisal review; comments are personal data, never logged (D140 rule 3, V-2). */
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
    overallRating: OverallRatingSchema.nullable(),
    status: AppraisalReviewStatusSchema,
    completedAt: UtcDateTimeSchema.nullable(),
    signedOffAt: UtcDateTimeSchema.nullable(),
    ...timestamps,
  })
  .refine(
    (r) => !isReviewDone(r.status) || r.overallRating !== null,
    issue("overallRating", "overallRating is required when status is completed or signed_off"),
  )
  .refine(
    (r) => isReviewDone(r.status) === (r.completedAt !== null),
    issue("completedAt", "completedAt is set iff status is completed or signed_off"),
  )
  .refine(
    (r) => (r.status === "signed_off") === (r.signedOffAt !== null),
    issue("signedOffAt", "signedOffAt is set iff status is signed_off"),
  )
  .refine(
    (r) => r.signedOffAt === null || r.completedAt === null || gte(r.signedOffAt, r.completedAt),
    issue("signedOffAt", "signedOffAt is before completedAt"),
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
  .refine(
    (c) => c.startsOn === null || c.endsOn === null || gte(c.endsOn, c.startsOn),
    issue("endsOn", "endsOn is before startsOn"),
  )
  .refine(validOrder, orderIssue);
export type PdCourse = z.infer<typeof PdCourseSchema>;

/** A staff certification; `certificateFileId` is a D126 file id only (D140 rule 6). */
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
  .refine(
    (c) => c.expiresOn === null || gt(c.expiresOn, c.issuedOn),
    issue("expiresOn", "expiresOn must be after issuedOn"),
  )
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
export const AppraisalAiDecisionInputSchema = z.strictObject({
  decision: AppraisalAiSuggestionDecisionSchema.extract(["accepted", "rejected"]),
});
export type AppraisalAiDecisionInput = z.infer<typeof AppraisalAiDecisionInputSchema>;

/** AI advice; it never changes a rating, goal or review itself (D140 rule 2, A-4, A-5). */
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
  .refine(
    (s) => (s.kind === "observation_summary") === (s.observationId !== null),
    issue("observationId", "observationId is set iff kind is observation_summary"),
  )
  .refine(
    (s) => (s.kind === "pd_suggestion") === (s.appraisalReviewId !== null),
    issue("appraisalReviewId", "appraisalReviewId is set iff kind is pd_suggestion"),
  )
  .refine(
    (s) => unique(s.suggestedPdCourseIds),
    issue("suggestedPdCourseIds", "suggestedPdCourseIds must be unique"),
  )
  .refine(
    (s) => s.kind === "pd_suggestion" || s.suggestedPdCourseIds.length === 0,
    issue(
      "suggestedPdCourseIds",
      "suggestedPdCourseIds must be empty unless kind is pd_suggestion",
    ),
  )
  .refine(
    (s) => (s.decision !== "pending") === (s.decidedByStaffProfileId !== null),
    issue("decidedByStaffProfileId", "decidedByStaffProfileId is set iff decision is not pending"),
  )
  .refine(
    (s) => (s.decision !== "pending") === (s.decidedAt !== null),
    issue("decidedAt", "decidedAt is set iff decision is not pending"),
  )
  .refine(
    (s) => s.decidedAt === null || gte(s.decidedAt, s.createdAt),
    issue("decidedAt", "decidedAt is before createdAt"),
  );
export type AppraisalAiSuggestion = z.infer<typeof AppraisalAiSuggestionSchema>;
