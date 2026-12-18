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
 * M67 placement & careers contracts (NEX-507, D140 rule 2, D192 rule 7): recruiters (organisations), placement drives
 * with eligibility rules and rounds, learner applications, offers, career guidance sessions, and two AI helpers —
 * résumé review (advice to the learner only) and job matching — that suggest with reasons and never reject anyone.
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;

/** D126 opaque file id: no URL, no storage path. */
const FileIdSchema = z.string().regex(/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/, {
  message: "Must be an opaque file id",
});

export const RecruiterStatusSchema = z.enum(["active", "blocked"]);
export type RecruiterStatus = z.infer<typeof RecruiterStatusSchema>;
/** A recruiting organisation; the contact is a business contact, not a learner. */
export const RecruiterSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  name: NameSchema,
  sector: trimmed(60),
  website: z.url({ protocol: /^https$/ }).nullable(),
  contactName: NameSchema,
  contactEmail: EmailSchema,
  status: RecruiterStatusSchema,
  createdAt: UtcDateTimeSchema,
});
export type Recruiter = z.infer<typeof RecruiterSchema>;

export const PlacementDriveModeSchema = z.enum(["on_campus", "virtual", "off_campus"]);
export type PlacementDriveMode = z.infer<typeof PlacementDriveModeSchema>;
export const PlacementDriveStatusSchema = z.enum(["draft", "open", "closed", "completed"]);
export type PlacementDriveStatus = z.infer<typeof PlacementDriveStatusSchema>;
export const PlacementEligibilitySchema = z
  .strictObject({
    programmeIds: z.array(IdSchema).max(50),
    /** Grade point in basis points of the scale's maximum (e.g. 7.5 / 10 = 7500). */
    minGradePointBps: z.int().min(0).max(10_000).nullable(),
    graduationYears: z.array(z.int().min(2000).max(2100)).max(5),
    maxActiveBacklogs: z.int().min(0).max(20).nullable(),
  })
  .superRefine((e, ctx) => {
    if (!isUnique(e.programmeIds)) issue(ctx, "programmeIds", "Programmes must be unique");
    if (!isUnique(e.graduationYears)) issue(ctx, "graduationYears", "Years must be unique");
  });
export type PlacementEligibility = z.infer<typeof PlacementEligibilitySchema>;

const PlacementDriveObject = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  recruiterId: IdSchema,
  title: NameSchema,
  roles: z.array(trimmed(80)).min(1).max(10),
  mode: PlacementDriveModeSchema,
  opensAt: UtcDateTimeSchema,
  closesAt: UtcDateTimeSchema,
  eligibility: PlacementEligibilitySchema,
  /** Round names in the order they run. */
  rounds: z.array(trimmed(40)).min(1).max(8),
  ctcMin: MinorUnitsSchema.min(0).nullable(),
  ctcMax: MinorUnitsSchema.min(0).nullable(),
  /** Set iff `ctcMin` or `ctcMax` is set. */
  currency: CurrencyCodeSchema.nullable(),
  status: PlacementDriveStatusSchema,
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
});
function validateDrive(
  d: Pick<
    z.infer<typeof PlacementDriveObject>,
    "opensAt" | "closesAt" | "rounds" | "ctcMin" | "ctcMax" | "currency"
  >,
  ctx: z.RefinementCtx,
) {
  if (at(d.closesAt) <= at(d.opensAt)) issue(ctx, "closesAt", "closesAt must be after opensAt");
  if (!isUnique(d.rounds)) issue(ctx, "rounds", "Rounds must be unique");
  if (d.ctcMin !== null && d.ctcMax !== null && d.ctcMin > d.ctcMax) {
    issue(ctx, "ctcMax", "ctcMin must not be above ctcMax");
  }
  if ((d.ctcMin !== null || d.ctcMax !== null) !== (d.currency !== null)) {
    issue(ctx, "currency", "currency is set iff a CTC is set");
  }
}
export const PlacementDriveSchema = PlacementDriveObject.superRefine((d, ctx) => {
  validateDrive(d, ctx);
  if (at(d.updatedAt) < at(d.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
});
export type PlacementDrive = z.infer<typeof PlacementDriveSchema>;

export const PlacementApplicationStatusSchema = z.enum([
  "applied",
  "shortlisted",
  "in_rounds",
  "selected",
  "not_selected",
  "withdrawn",
]);
export type PlacementApplicationStatus = z.infer<typeof PlacementApplicationStatusSchema>;
export const PlacementApplicationSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    driveId: IdSchema,
    learnerId: IdSchema,
    resumeFileId: FileIdSchema,
    /** 0 before the first round. */
    currentRound: z.int().min(0).max(8),
    status: PlacementApplicationStatusSchema,
    /** Required for `not_selected`: a person decides, never the AI (D192 rule 7). */
    decidedByStaffProfileId: IdSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((a, ctx) => {
    if (a.status === "not_selected" && a.decidedByStaffProfileId === null) {
      issue(ctx, "decidedByStaffProfileId", "not_selected needs the person who decided");
    }
    if (at(a.updatedAt) < at(a.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
  });
export type PlacementApplication = z.infer<typeof PlacementApplicationSchema>;

export const PlacementOfferStatusSchema = z.enum(["offered", "accepted", "declined", "revoked"]);
export type PlacementOfferStatus = z.infer<typeof PlacementOfferStatusSchema>;
export const PlacementOfferSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    applicationId: IdSchema,
    role: trimmed(80),
    ctcAnnual: MinorUnitsSchema.min(0),
    currency: CurrencyCodeSchema,
    joiningOn: IsoDateSchema.nullable(),
    offerLetterFileId: FileIdSchema.nullable(),
    status: PlacementOfferStatusSchema,
    /** Set iff `accepted` or `declined`. */
    respondedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((o, ctx) => {
    const responded = o.status === "accepted" || o.status === "declined";
    if (responded !== (o.respondedAt !== null)) {
      issue(ctx, "respondedAt", "respondedAt is set iff accepted or declined");
    }
    if (o.respondedAt !== null && at(o.respondedAt) < at(o.createdAt)) {
      issue(ctx, "respondedAt", "respondedAt is before createdAt");
    }
  });
export type PlacementOffer = z.infer<typeof PlacementOfferSchema>;

export const GuidanceSessionSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  learnerId: IdSchema,
  counsellorStaffProfileId: IdSchema,
  at: UtcDateTimeSchema,
  topic: trimmed(120),
  /** Personal data about the learner; sealed by the build. */
  notes: trimmed(2000).nullable(),
  nextStep: trimmed(300).nullable(),
});
export type GuidanceSession = z.infer<typeof GuidanceSessionSchema>;

export const ResumeSuggestionSchema = z.strictObject({
  section: trimmed(40),
  suggestion: trimmed(300),
});
export type ResumeSuggestion = z.infer<typeof ResumeSuggestionSchema>;

/** AI résumé advice for the learner only — never shown to recruiters (A-3…A-5). */
export const ResumeReviewSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  learnerId: IdSchema,
  /** Set when the review was asked for one application. */
  applicationId: IdSchema.nullable(),
  aiGenerated: z.literal(true),
  suggestions: z.array(ResumeSuggestionSchema).min(1).max(10),
  reasons: z.array(trimmed(300)).min(1).max(5),
  createdAt: UtcDateTimeSchema,
});
export type ResumeReview = z.infer<typeof ResumeReviewSchema>;

export const JobMatchBandSchema = z.enum(["strong", "possible", "weak"]);
export type JobMatchBand = z.infer<typeof JobMatchBandSchema>;
export const JobMatchDecisionSchema = z.enum(["pending", "shown", "dismissed"]);
export type JobMatchDecision = z.infer<typeof JobMatchDecisionSchema>;
/**
 * AI job match between a learner and a drive (D140 rule 2, D192 rule 7): a suggestion with reasons from programme,
 * grades, skills and stated interests only — never gender, age, religion, caste, disability, photo or address. No
 * auto-reject and no ranking shown to recruiters; a person decides whether the learner sees it.
 */
export const JobMatchSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    driveId: IdSchema,
    aiGenerated: z.literal(true),
    band: JobMatchBandSchema,
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: JobMatchDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((m, ctx) => {
    const decided = m.decision !== "pending";
    if (decided !== (m.decidedByStaffProfileId !== null) || decided !== (m.decidedAt !== null)) {
      issue(ctx, "decidedAt", "decider and decidedAt are set iff the match is decided");
    }
    if (m.decidedAt !== null && at(m.decidedAt) < at(m.createdAt)) {
      issue(ctx, "decidedAt", "decidedAt is before createdAt");
    }
  });
export type JobMatch = z.infer<typeof JobMatchSchema>;
const nonEmpty = (value: object) => Object.values(value).some((field) => field !== undefined);
export const RecruiterInputSchema = RecruiterSchema.omit({
  id: true,
  tenantId: true,
  status: true,
  createdAt: true,
});
export type RecruiterInput = z.infer<typeof RecruiterInputSchema>;
export const RecruiterPatchSchema = RecruiterInputSchema.extend({ status: RecruiterStatusSchema })
  .partial()
  .refine(nonEmpty);
export type RecruiterPatch = z.infer<typeof RecruiterPatchSchema>;
const DriveInputObject = PlacementDriveObject.omit({
  id: true,
  tenantId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
});
export const PlacementDriveInputSchema = DriveInputObject.superRefine(validateDrive);
export type PlacementDriveInput = z.infer<typeof PlacementDriveInputSchema>;
export const PlacementDrivePatchSchema = DriveInputObject.omit({ recruiterId: true })
  .extend({ status: PlacementDriveStatusSchema })
  .partial()
  .refine(nonEmpty);
export type PlacementDrivePatch = z.infer<typeof PlacementDrivePatchSchema>;
export const PlacementApplicationInputSchema = z.strictObject({
  driveId: IdSchema,
  resumeFileId: FileIdSchema,
});
export type PlacementApplicationInput = z.infer<typeof PlacementApplicationInputSchema>;
export const RoundResultInputSchema = z.strictObject({
  outcome: z.enum(["shortlist", "advance", "selected", "not_selected"]),
});
export type RoundResultInput = z.infer<typeof RoundResultInputSchema>;
export const PlacementOfferInputSchema = z.strictObject({
  applicationId: IdSchema,
  role: trimmed(80),
  ctcAnnual: MinorUnitsSchema.min(0),
  currency: CurrencyCodeSchema,
  joiningOn: IsoDateSchema.nullable(),
  offerLetterFileId: FileIdSchema.nullable(),
});
export type PlacementOfferInput = z.infer<typeof PlacementOfferInputSchema>;
export const PlacementOfferResponseInputSchema = z.strictObject({
  response: z.enum(["accepted", "declined"]),
});
export type PlacementOfferResponseInput = z.infer<typeof PlacementOfferResponseInputSchema>;
export const GuidanceSessionInputSchema = GuidanceSessionSchema.omit({
  id: true,
  tenantId: true,
  counsellorStaffProfileId: true,
});
export type GuidanceSessionInput = z.infer<typeof GuidanceSessionInputSchema>;
export const GuidanceSessionPatchSchema = GuidanceSessionInputSchema.pick({
  notes: true,
  nextStep: true,
})
  .partial()
  .refine(nonEmpty);
export type GuidanceSessionPatch = z.infer<typeof GuidanceSessionPatchSchema>;
export const ResumeReviewRequestInputSchema = z.strictObject({
  applicationId: IdSchema.nullable(),
});
export type ResumeReviewRequestInput = z.infer<typeof ResumeReviewRequestInputSchema>;
export const JobMatchDecisionInputSchema = z.strictObject({
  decision: z.enum(["shown", "dismissed"]),
});
export type JobMatchDecisionInput = z.infer<typeof JobMatchDecisionInputSchema>;
