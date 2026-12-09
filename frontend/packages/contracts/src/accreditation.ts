import { z } from "zod";
import {
  CountryCodeSchema,
  IdSchema,
  InstitutionTypeSchema,
  ModuleIdSchema,
  NameSchema,
  UtcDateTimeSchema,
} from "./common";

const AccreditationFrameworkCodeSchema = z.string().regex(/^[A-Z0-9][A-Z0-9-]{1,31}$/);
const AccreditationCriterionCodeSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9.-]{0,31}$/);
const AccreditationSourceEntitySchema = z.string().regex(/^[a-z][a-z0-9_]{1,40}$/);
/** Opaque D126 file id (no storage key or URL). */
const AccreditationFileIdSchema = IdSchema.regex(/^[^:/\\\s]+$/);

const timestamps = {
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
};

function sortableInstant(value: string): string {
  // UTC timestamps can omit seconds or include fractions finer than milliseconds.
  const [time = "", fraction = ""] = value.slice(0, -1).split(".");
  return `${time.padEnd(19, ":00")}.${fraction.replace(/0+$/, "")}`;
}

function timestampsInOrder({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) {
  return sortableInstant(updatedAt) >= sortableInstant(createdAt);
}

const timestampIssue = {
  message: "updatedAt is before createdAt",
  path: ["updatedAt"],
};

function hasAtMostTwoDecimals(value: number): boolean {
  return Math.round(value * 100) / 100 === value;
}

export const AccreditationFrameworkStatusSchema = z.enum(["draft", "active", "retired"]);
export type AccreditationFrameworkStatus = z.infer<typeof AccreditationFrameworkStatusSchema>;

/**
 * Global (`tenantId: null`) or tenant-defined accreditation framework.
 * Demo frameworks stay labelled until confirmed.
 */
export const AccreditationFrameworkSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema.nullable(),
    code: AccreditationFrameworkCodeSchema,
    name: NameSchema,
    authority: NameSchema,
    country: CountryCodeSchema.nullable(),
    institutionTypes: z.array(InstitutionTypeSchema).min(1).max(8),
    version: z.string().trim().min(1).max(20),
    status: AccreditationFrameworkStatusSchema,
    demo: z.boolean(),
    ...timestamps,
  })
  .refine(({ institutionTypes }) => new Set(institutionTypes).size === institutionTypes.length, {
    message: "institutionTypes must be unique",
    path: ["institutionTypes"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type AccreditationFramework = z.infer<typeof AccreditationFrameworkSchema>;

/** Criterion within an accreditation framework (top-level or nested under `parentId`). */
export const AccreditationCriterionSchema = z
  .strictObject({
    id: IdSchema,
    frameworkId: IdSchema,
    parentId: IdSchema.nullable(),
    code: AccreditationCriterionCodeSchema,
    title: z.string().trim().min(1).max(300),
    description: z.string().trim().min(1).max(2000).nullable(),
    weight: z
      .number()
      .min(0)
      .max(100)
      .refine(hasAtMostTwoDecimals, { message: "weight must have at most 2 decimal places" })
      .nullable(),
    sortOrder: z.int().min(0).max(9999),
    ...timestamps,
  })
  .refine(({ id, parentId }) => parentId !== id, {
    message: "parentId cannot equal id",
    path: ["parentId"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type AccreditationCriterion = z.infer<typeof AccreditationCriterionSchema>;

export const AccreditationEvidenceSourceRefSchema = z.strictObject({
  entity: AccreditationSourceEntitySchema,
  id: IdSchema,
});
export type AccreditationEvidenceSourceRef = z.infer<typeof AccreditationEvidenceSourceRefSchema>;

export const AccreditationEvidenceStatusSchema = z.enum(["proposed", "accepted", "rejected"]);
export type AccreditationEvidenceStatus = z.infer<typeof AccreditationEvidenceStatusSchema>;

/**
 * Link between an accreditation criterion and supporting evidence.
 * AI suggestions stay `proposed` until a person decides (A-4); `summary` names evidence,
 * never personal values (V-2). File references are opaque D126 file ids (D140 rule 6).
 */
export const AccreditationEvidenceLinkSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    criterionId: IdSchema,
    sourceModule: ModuleIdSchema,
    sourceRef: AccreditationEvidenceSourceRefSchema.nullable(),
    /** Opaque D126 file id (no storage key or URL). */
    fileId: AccreditationFileIdSchema.nullable(),
    summary: z.string().trim().min(1).max(500),
    aiSuggested: z.boolean(),
    status: AccreditationEvidenceStatusSchema,
    reviewedByStaffProfileId: IdSchema.nullable(),
    reviewedAt: UtcDateTimeSchema.nullable(),
    ...timestamps,
  })
  .refine(({ sourceRef, fileId }) => sourceRef !== null || fileId !== null, {
    message: "At least one of sourceRef or fileId is required",
    path: ["sourceRef"],
  })
  .refine(
    ({ status, reviewedByStaffProfileId }) =>
      (reviewedByStaffProfileId !== null) === (status !== "proposed"),
    {
      message: "reviewedByStaffProfileId is set iff status is accepted or rejected",
      path: ["reviewedByStaffProfileId"],
    },
  )
  .refine(({ status, reviewedAt }) => (reviewedAt !== null) === (status !== "proposed"), {
    message: "reviewedAt is set iff status is accepted or rejected",
    path: ["reviewedAt"],
  })
  .refine(
    ({ createdAt, reviewedAt }) =>
      reviewedAt === null || sortableInstant(reviewedAt) >= sortableInstant(createdAt),
    {
      message: "reviewedAt is before createdAt",
      path: ["reviewedAt"],
    },
  )
  .refine(timestampsInOrder, timestampIssue);
export type AccreditationEvidenceLink = z.infer<typeof AccreditationEvidenceLinkSchema>;

export const AccreditationSelfStudyStatusSchema = z.enum([
  "drafting",
  "in_review",
  "approved",
  "submitted",
]);
export type AccreditationSelfStudyStatus = z.infer<typeof AccreditationSelfStudyStatusSchema>;

export const AccreditationSelfStudySectionSchema = z
  .strictObject({
    criterionId: IdSchema,
    body: z.string().trim().min(1).max(20000),
    aiDrafted: z.boolean(),
    reviewedByStaffProfileId: IdSchema.nullable(),
    reviewedAt: UtcDateTimeSchema.nullable(),
  })
  .refine(
    ({ reviewedByStaffProfileId, reviewedAt }) =>
      (reviewedByStaffProfileId !== null) === (reviewedAt !== null),
    {
      message: "reviewedByStaffProfileId and reviewedAt must be set together",
      path: ["reviewedAt"],
    },
  );
export type AccreditationSelfStudySection = z.infer<typeof AccreditationSelfStudySectionSchema>;

function isApprovedOrSubmitted(status: AccreditationSelfStudyStatus): boolean {
  return status === "approved" || status === "submitted";
}

/**
 * Self-study report prepared for an accreditation cycle.
 * AI drafts are labelled (A-5) and a person approves and submits to the authority by hand
 * (A-4, D140 rule 6). `outputFileId` is an opaque D126 file id (no storage key or URL).
 */
export const AccreditationSelfStudyReportSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    frameworkId: IdSchema,
    cycleLabel: z.string().trim().min(1).max(50),
    status: AccreditationSelfStudyStatusSchema,
    sections: z.array(AccreditationSelfStudySectionSchema).min(1).max(100),
    approvedByStaffProfileId: IdSchema.nullable(),
    approvedAt: UtcDateTimeSchema.nullable(),
    submittedAt: UtcDateTimeSchema.nullable(),
    /** Opaque D126 file id (no storage key or URL). */
    outputFileId: AccreditationFileIdSchema.nullable(),
    ...timestamps,
  })
  .refine(
    ({ sections }) =>
      new Set(sections.map(({ criterionId }) => criterionId)).size === sections.length,
    {
      message: "Section criterionIds must be unique",
      path: ["sections"],
    },
  )
  .refine(
    ({ status, approvedByStaffProfileId }) =>
      (approvedByStaffProfileId !== null) === isApprovedOrSubmitted(status),
    {
      message: "approvedByStaffProfileId is set iff status is approved or submitted",
      path: ["approvedByStaffProfileId"],
    },
  )
  .refine(({ status, approvedAt }) => (approvedAt !== null) === isApprovedOrSubmitted(status), {
    message: "approvedAt is set iff status is approved or submitted",
    path: ["approvedAt"],
  })
  .refine(
    ({ createdAt, approvedAt }) =>
      approvedAt === null || sortableInstant(approvedAt) >= sortableInstant(createdAt),
    {
      message: "approvedAt is before createdAt",
      path: ["approvedAt"],
    },
  )
  .refine(({ status, submittedAt }) => (submittedAt !== null) === (status === "submitted"), {
    message: "submittedAt is set iff status is submitted",
    path: ["submittedAt"],
  })
  .refine(
    ({ approvedAt, submittedAt }) =>
      submittedAt === null ||
      approvedAt === null ||
      sortableInstant(submittedAt) >= sortableInstant(approvedAt),
    {
      message: "submittedAt is before approvedAt",
      path: ["submittedAt"],
    },
  )
  .refine(({ status, outputFileId }) => (outputFileId !== null) === (status === "submitted"), {
    message: "outputFileId is set iff status is submitted",
    path: ["outputFileId"],
  })
  .refine(
    ({ status, sections }) =>
      !isApprovedOrSubmitted(status) ||
      sections.every((section) => !section.aiDrafted || section.reviewedByStaffProfileId !== null),
    {
      message: "Every AI-drafted section must be reviewed before approval or submission",
      path: ["sections"],
    },
  )
  .refine(timestampsInOrder, timestampIssue);
export type AccreditationSelfStudyReport = z.infer<typeof AccreditationSelfStudyReportSchema>;

export const AccreditationEvidenceLinkInputSchema = z.strictObject({
  clientId: z.uuid(),
  institutionId: IdSchema,
  criterionId: IdSchema,
  sourceModule: ModuleIdSchema,
  sourceRef: AccreditationEvidenceSourceRefSchema,
  summary: AccreditationEvidenceLinkSchema.shape.summary,
});
export type AccreditationEvidenceLinkInput = z.infer<typeof AccreditationEvidenceLinkInputSchema>;

export const AccreditationEvidenceReviewInputSchema = z.strictObject({
  decision: AccreditationEvidenceStatusSchema.exclude(["proposed"]),
});
export type AccreditationEvidenceReviewInput = z.infer<
  typeof AccreditationEvidenceReviewInputSchema
>;

export const AccreditationSectionInputSchema = z.strictObject({
  criterionId: IdSchema,
  body: AccreditationSelfStudySectionSchema.shape.body,
});
export type AccreditationSectionInput = z.infer<typeof AccreditationSectionInputSchema>;

export const AccreditationSectionReviewInputSchema = z.strictObject({ criterionId: IdSchema });
export type AccreditationSectionReviewInput = z.infer<typeof AccreditationSectionReviewInputSchema>;

export const AccreditationSelfStudyStatusInputSchema = z.strictObject({
  status: AccreditationSelfStudyStatusSchema.exclude(["submitted"]),
});
export type AccreditationSelfStudyStatusInput = z.infer<
  typeof AccreditationSelfStudyStatusInputSchema
>;
