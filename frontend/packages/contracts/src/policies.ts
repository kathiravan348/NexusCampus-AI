import { z } from "zod";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";

const POLICY_CODE = /^[A-Z0-9][A-Z0-9-]{1,31}$/;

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

const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };
const timestampsInOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  atOrAfter(updatedAt, createdAt);
const timestampIssue = { message: "updatedAt is before createdAt", path: ["updatedAt"] };

export const PolicyAudienceSchema = z.enum([
  "all_staff",
  "teaching_staff",
  "learners",
  "guardians",
  "governors",
]);
export type PolicyAudience = z.infer<typeof PolicyAudienceSchema>;

export const PolicyCategorySchema = z.enum([
  "safeguarding",
  "academic",
  "hr",
  "finance",
  "it_data",
  "health_safety",
  "other",
]);
export type PolicyCategory = z.infer<typeof PolicyCategorySchema>;

/** Institutional policy record (M90). `institutionId: null` covers the whole tenant. */
export const PolicySchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema.nullable(),
    code: z.string().regex(POLICY_CODE, {
      message: "Must be an uppercase policy code (A-Z, 0-9, -)",
    }),
    title: NameSchema,
    category: PolicyCategorySchema,
    ownerStaffProfileId: IdSchema,
    reviewEveryMonths: z.int().min(1).max(60),
    active: z.boolean(),
    ...timestamps,
  })
  .refine(timestampsInOrder, timestampIssue);
export type Policy = z.infer<typeof PolicySchema>;

export const PolicyVersionStatusSchema = z.enum(["draft", "approved", "superseded"]);
export type PolicyVersionStatus = z.infer<typeof PolicyVersionStatusSchema>;

/**
 * Versioned policy document (M90).
 * An approved version is never edited — a change is a new version (D140 rule 5).
 * `fileId` is an opaque D126 file id only (no storage keys or URLs).
 */
export const PolicyVersionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    policyId: IdSchema,
    version: z.int().min(1),
    fileId: IdSchema,
    changeSummary: z.string().trim().min(1).max(1000),
    status: PolicyVersionStatusSchema,
    approvedByStaffProfileId: IdSchema.nullable(),
    approvedAt: UtcDateTimeSchema.nullable(),
    approvingBodyId: IdSchema.nullable(),
    effectiveFrom: IsoDateSchema.nullable(),
    nextReviewOn: IsoDateSchema.nullable(),
    acknowledgementRequired: z.boolean(),
    audiences: z.array(PolicyAudienceSchema).max(5).refine(unique, {
      message: "audiences must be unique",
    }),
    acknowledgeWithinDays: z.int().min(1).max(90).nullable(),
    ...timestamps,
  })
  .refine((v) => (v.approvedByStaffProfileId !== null) === (v.status !== "draft"), {
    message: "approvedByStaffProfileId is set iff status is approved or superseded",
    path: ["approvedByStaffProfileId"],
  })
  .refine((v) => (v.approvedAt !== null) === (v.status !== "draft"), {
    message: "approvedAt is set iff status is approved or superseded",
    path: ["approvedAt"],
  })
  .refine((v) => v.approvedAt === null || atOrAfter(v.approvedAt, v.createdAt), {
    message: "approvedAt is before createdAt",
    path: ["approvedAt"],
  })
  .refine((v) => (v.effectiveFrom !== null) === (v.status !== "draft"), {
    message: "effectiveFrom is set iff status is approved or superseded",
    path: ["effectiveFrom"],
  })
  .refine((v) => (v.nextReviewOn !== null) === (v.effectiveFrom !== null), {
    message: "nextReviewOn is set iff effectiveFrom is set",
    path: ["nextReviewOn"],
  })
  .refine(
    (v) => v.effectiveFrom === null || v.nextReviewOn === null || v.nextReviewOn > v.effectiveFrom,
    {
      message: "nextReviewOn must be after effectiveFrom",
      path: ["nextReviewOn"],
    },
  )
  .refine((v) => v.audiences.length > 0 === v.acknowledgementRequired, {
    message: "audiences must have 1-5 items when acknowledgementRequired is true, else empty",
    path: ["audiences"],
  })
  .refine((v) => (v.acknowledgeWithinDays !== null) === v.acknowledgementRequired, {
    message: "acknowledgeWithinDays is set iff acknowledgementRequired is true",
    path: ["acknowledgeWithinDays"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type PolicyVersion = z.infer<typeof PolicyVersionSchema>;

export const PolicyAcknowledgementSubjectKindSchema = z.enum(["staff", "learner", "guardian"]);
export type PolicyAcknowledgementSubjectKind = z.infer<
  typeof PolicyAcknowledgementSubjectKindSchema
>;

export const PolicyAcknowledgementSubjectSchema = z.strictObject({
  kind: PolicyAcknowledgementSubjectKindSchema,
  id: IdSchema,
});
export type PolicyAcknowledgementSubject = z.infer<typeof PolicyAcknowledgementSubjectSchema>;

/**
 * Append-only record of a mandatory policy acknowledgement (M90).
 * No free text and no device or location data (V-2).
 */
export const PolicyAcknowledgementSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    policyVersionId: IdSchema,
    subject: PolicyAcknowledgementSubjectSchema,
    acknowledgedAt: UtcDateTimeSchema,
    clientId: z.uuid(),
    createdAt: UtcDateTimeSchema,
  })
  .refine((ack) => atOrAfter(ack.createdAt, ack.acknowledgedAt), {
    message: "createdAt is before acknowledgedAt",
    path: ["createdAt"],
  });
export type PolicyAcknowledgement = z.infer<typeof PolicyAcknowledgementSchema>;

/** Input for approving a draft policy version (M90, D140 rule 5, NEX-430). */
export const PolicyVersionApproveInputSchema = z
  .strictObject({
    effectiveFrom: IsoDateSchema,
    nextReviewOn: IsoDateSchema.nullable(),
    approvingBodyId: IdSchema.nullable(),
  })
  .refine((v) => v.nextReviewOn === null || v.nextReviewOn > v.effectiveFrom, {
    message: "nextReviewOn must be after effectiveFrom",
    path: ["nextReviewOn"],
  });
export type PolicyVersionApproveInput = z.infer<typeof PolicyVersionApproveInputSchema>;

/** Input for acknowledging an approved policy version for oneself (M90, V-2, NEX-430). */
export const PolicyAcknowledgementInputSchema = z.strictObject({
  clientId: z.uuid(),
  policyVersionId: IdSchema,
});
export type PolicyAcknowledgementInput = z.infer<typeof PolicyAcknowledgementInputSchema>;
