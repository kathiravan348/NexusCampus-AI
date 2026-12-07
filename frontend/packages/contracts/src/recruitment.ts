import { z } from "zod";
import {
  CurrencyCodeSchema,
  EmailSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  NameSchema,
  PhoneE164Schema,
  UtcDateTimeSchema,
} from "./common";
/**
 * M47 recruitment contracts (NEX-388, D140): job posts, applicants, AI CV screening, interviews
 * and offers. AI in employment is high-risk (A-4, A-5): suggestions never act by themselves.
 */
const notBefore = (from: string, to: string) => Date.parse(to) >= Date.parse(from);
const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;
const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };
const validTimestampOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  notBefore(createdAt, updatedAt);
const timestampOrderIssue = { message: "updatedAt is before createdAt", path: ["updatedAt"] };
const MAX_CV_BYTES = 10 * 1024 * 1024;
const ProviderKeySchema = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/, {
  message: "Must be 2–32 lowercase letters, digits or underscores starting with a letter",
});
const Sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/, {
  message: "Must be a 64-character lowercase SHA-256 hex digest",
});
const isPlainFileName = (s: string) => {
  const t = s.trim();
  const printable = [...s].every((c) => c.charCodeAt(0) >= 32);
  return t.length > 0 && t !== "." && t !== ".." && !/[/:\\]/.test(s) && printable;
};
const PlainCvFileNameSchema = z.string().min(1).max(255).refine(isPlainFileName, {
  message: "fileName must be a plain file name",
});

export const JobPostStatusSchema = z.enum(["draft", "published", "closed"]);
export type JobPostStatus = z.infer<typeof JobPostStatusSchema>;
/** External job-board reference: provider key and external id only, never secrets (D140). */
export const JobPostChannelSchema = z.strictObject({
  providerKey: ProviderKeySchema,
  externalId: z.string().trim().min(1).max(200).nullable(),
});
export type JobPostChannel = z.infer<typeof JobPostChannelSchema>;
/** Hiring post linked to an M47 position; AI-drafted posts are still published by a person. */
export const JobPostSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    positionId: IdSchema,
    title: NameSchema,
    description: z.string().trim().min(1).max(5000),
    closesOn: IsoDateSchema,
    status: JobPostStatusSchema,
    publishedAt: UtcDateTimeSchema.nullable(),
    channels: z
      .array(JobPostChannelSchema)
      .max(10)
      .refine((list) => isUnique(list.map((c) => c.providerKey)), {
        message: "channel providerKeys must be unique",
      }),
    aiDrafted: z.boolean(),
    ...timestamps,
  })
  .refine((p) => (p.status !== "draft") === (p.publishedAt !== null), {
    message: "publishedAt is required iff status is not draft",
    path: ["publishedAt"],
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type JobPost = z.infer<typeof JobPostSchema>;

export const ApplicantSourceSchema = z.enum(["direct", "channel", "referral", "import"]);
export type ApplicantSource = z.infer<typeof ApplicantSourceSchema>;
export const ApplicantStageSchema = z.enum([
  "applied",
  "screening",
  "interview",
  "offer",
  "hired",
  "rejected",
  "withdrawn",
]);
export type ApplicantStage = z.infer<typeof ApplicantStageSchema>;
export const ApplicantRejectionReasonSchema = z.enum([
  "not_qualified",
  "position_filled",
  "failed_interview",
  "other",
]);
export type ApplicantRejectionReason = z.infer<typeof ApplicantRejectionReasonSchema>;
/** Uploaded CV metadata only — no storage key or URL (D126); max 10 MiB. */
export const ApplicantCvSchema = z.strictObject({
  fileName: PlainCvFileNameSchema,
  sizeBytes: z.int().min(1).max(MAX_CV_BYTES),
  sha256: Sha256HexSchema,
});
export type ApplicantCv = z.infer<typeof ApplicantCvSchema>;
const validRejection = (a: { stage: string; rejectionReason: unknown }) =>
  (a.stage === "rejected") === (a.rejectionReason !== null);
const rejectionIssue = {
  message: "rejectionReason is required iff stage is rejected",
  path: ["rejectionReason"],
};
const ApplicantFields = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  jobPostId: IdSchema,
  fullName: NameSchema,
  email: EmailSchema,
  phone: PhoneE164Schema.nullable(),
  source: ApplicantSourceSchema,
  stage: ApplicantStageSchema,
  rejectionReason: ApplicantRejectionReasonSchema.nullable(),
  cv: ApplicantCvSchema.nullable(),
  retainUntil: IsoDateSchema,
  ...timestamps,
});
/**
 * Job applicant record. No date of birth, gender, photo, religion, caste, disability or marital
 * field exists, so none can reach the model (D140 rule 2). `retainUntil` sets retention (D140).
 */
export const ApplicantSchema = ApplicantFields.refine(validRejection, rejectionIssue).refine(
  validTimestampOrder,
  timestampOrderIssue,
);
export type Applicant = z.infer<typeof ApplicantSchema>;
type MoveStage = Exclude<ApplicantStage, "applied">;
/** Move an applicant to a new stage (NEX-415): never `applied`; reason required iff `rejected`. */
export const ApplicantStageMoveInputSchema = ApplicantFields.pick({
  stage: true,
  rejectionReason: true,
})
  .refine(
    (a): a is { stage: MoveStage; rejectionReason: ApplicantRejectionReason | null } =>
      a.stage !== "applied",
    { message: "stage cannot be applied", path: ["stage"] },
  )
  .refine(validRejection, rejectionIssue);
export type ApplicantStageMoveInput = z.infer<typeof ApplicantStageMoveInputSchema>;

export const CvMatchBandSchema = z.enum(["strong", "partial", "weak"]);
export type CvMatchBand = z.infer<typeof CvMatchBandSchema>;
export const CvScreeningDecisionSchema = z.enum(["pending", "accepted", "overridden"]);
export type CvScreeningDecision = z.infer<typeof CvScreeningDecisionSchema>;
export const CvScreeningReasonSchema = z.strictObject({
  criterion: z.string().trim().min(1).max(200),
  evidence: z.string().trim().min(1).max(500),
});
export type CvScreeningReason = z.infer<typeof CvScreeningReasonSchema>;
/**
 * AI CV screening suggestion with criteria evidence and the reviewer's decision (A-4, A-5).
 * A suggestion never moves a stage or rejects anyone by itself.
 */
export const CvScreeningSuggestionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    applicantId: IdSchema,
    /** Always labelled as AI output (AGENTS §7). */
    aiGenerated: z.literal(true),
    matchBand: CvMatchBandSchema,
    reasons: z.array(CvScreeningReasonSchema).min(1).max(10),
    biasCheckPassed: z.boolean(),
    createdAt: UtcDateTimeSchema,
    decision: CvScreeningDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
  })
  .refine(
    (s) =>
      (s.decision !== "pending") === (s.decidedByStaffProfileId !== null) &&
      (s.decision !== "pending") === (s.decidedAt !== null),
    {
      message: "decidedByStaffProfileId and decidedAt are required iff decision is not pending",
      path: ["decidedByStaffProfileId"],
    },
  )
  .refine((s) => s.decidedAt === null || notBefore(s.createdAt, s.decidedAt), {
    message: "decidedAt is before createdAt",
    path: ["decidedAt"],
  });
export type CvScreeningSuggestion = z.infer<typeof CvScreeningSuggestionSchema>;
/** Reviewer decision on an AI CV screening suggestion (NEX-415, A-4). */
export const CvScreeningDecisionInputSchema = z.strictObject({
  decision: CvScreeningDecisionSchema.exclude(["pending"]),
});
export type CvScreeningDecisionInput = z.infer<typeof CvScreeningDecisionInputSchema>;

export const InterviewModeSchema = z.enum(["in_person", "video", "phone"]);
export type InterviewMode = z.infer<typeof InterviewModeSchema>;
export const InterviewStatusSchema = z.enum(["scheduled", "done", "cancelled", "no_show"]);
export type InterviewStatus = z.infer<typeof InterviewStatusSchema>;
export const InterviewRecommendationSchema = z.enum(["hire", "hold", "reject"]);
export type InterviewRecommendation = z.infer<typeof InterviewRecommendationSchema>;
export const InterviewScoreSchema = z.strictObject({
  criterion: z.string().trim().min(1).max(200),
  staffProfileId: IdSchema,
  score: z.int().min(1).max(5),
});
export type InterviewScore = z.infer<typeof InterviewScoreSchema>;
const issue = (path: string[], message: string) => ({ code: "custom" as const, path, message });
function checkOutcome(
  i: { status: string; scores: readonly InterviewScore[]; recommendation: unknown },
  ctx: z.RefinementCtx,
) {
  if (i.status !== "done" && i.scores.length > 0) {
    ctx.addIssue(issue(["scores"], "scores must be empty unless status is done"));
  }
  if (!isUnique(i.scores.map((s) => JSON.stringify([s.criterion, s.staffProfileId])))) {
    ctx.addIssue(issue(["scores"], "scores must have unique criterion and staffProfileId pairs"));
  }
  if ((i.status === "done") !== (i.recommendation !== null)) {
    ctx.addIssue(issue(["recommendation"], "recommendation is required iff status is done"));
  }
}
const InterviewFields = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  applicantId: IdSchema,
  scheduledAt: UtcDateTimeSchema,
  durationMinutes: z.int().min(15).max(480),
  mode: InterviewModeSchema,
  panelStaffProfileIds: z
    .array(IdSchema)
    .min(1)
    .max(10)
    .refine(isUnique, { message: "panelStaffProfileIds must be unique" }),
  status: InterviewStatusSchema,
  scores: z.array(InterviewScoreSchema).max(20),
  recommendation: InterviewRecommendationSchema.nullable(),
  /** Personal data (V-2, V-7): never logged, sealed at build. */
  notes: z.string().trim().max(2000).nullable(),
  ...timestamps,
});
/**
 * Panel interview for an applicant. `notes` is personal data — never logged, sealed at build
 * (V-2, D140 rule 3). No recording or emotion field exists (V-7, D140 rule 2).
 */
export const InterviewSchema = InterviewFields.superRefine(checkOutcome)
  .refine((i) => i.scores.every((s) => i.panelStaffProfileIds.includes(s.staffProfileId)), {
    message: "every scorer must be in panelStaffProfileIds",
    path: ["scores"],
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type Interview = z.infer<typeof InterviewSchema>;
type OutcomeBody = {
  status: Exclude<InterviewStatus, "scheduled">;
  scores: InterviewScore[];
  recommendation: InterviewRecommendation | null;
};
const OutcomeFields = InterviewFields.pick({ status: true, scores: true, recommendation: true });
/** Record an interview outcome (NEX-416): done, cancelled or no_show; recommendation iff done. */
export const InterviewOutcomeInputSchema = OutcomeFields.refine(
  (i): i is OutcomeBody => i.status !== "scheduled",
  { message: "status cannot be scheduled", path: ["status"] },
).superRefine(checkOutcome);
export type InterviewOutcomeInput = z.infer<typeof InterviewOutcomeInputSchema>;

export const OfferStatusSchema = z.enum(["draft", "sent", "accepted", "declined", "withdrawn"]);
export type OfferStatus = z.infer<typeof OfferStatusSchema>;
const OfferFields = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  applicantId: IdSchema,
  positionId: IdSchema,
  startDate: IsoDateSchema,
  annualSalary: MinorUnitsSchema.min(1),
  currency: CurrencyCodeSchema,
  status: OfferStatusSchema,
  sentAt: UtcDateTimeSchema.nullable(),
  respondedAt: UtcDateTimeSchema.nullable(),
  ...timestamps,
});
/** Employment offer; `annualSalary` is integer minor units with currency (D9). */
export const OfferSchema = OfferFields.refine(
  (o) => (o.status !== "draft") === (o.sentAt !== null),
  { message: "sentAt is required iff status is not draft", path: ["sentAt"] },
)
  .refine(
    (o) => (o.status === "accepted" || o.status === "declined") === (o.respondedAt !== null),
    {
      message: "respondedAt is required iff status is accepted or declined",
      path: ["respondedAt"],
    },
  )
  .refine(
    (o) => o.respondedAt === null || o.sentAt === null || notBefore(o.sentAt, o.respondedAt),
    { message: "respondedAt is before sentAt", path: ["respondedAt"] },
  )
  .refine(validTimestampOrder, timestampOrderIssue);
export type Offer = z.infer<typeof OfferSchema>;
/** Candidate response to a sent employment offer (NEX-415). */
export const OfferResponseInputSchema = OfferFields.pick({ status: true }).refine(
  (o): o is { status: "accepted" | "declined" } =>
    o.status === "accepted" || o.status === "declined",
  { message: "status must be accepted or declined", path: ["status"] },
);
export type OfferResponseInput = z.infer<typeof OfferResponseInputSchema>;
