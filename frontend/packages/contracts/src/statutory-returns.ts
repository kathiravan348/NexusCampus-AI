import { z } from "zod";
import {
  CountryCodeSchema,
  IdSchema,
  InstitutionTypeSchema,
  IsoDateSchema,
  ModuleIdSchema,
  NameSchema,
  UtcDateTimeSchema,
} from "./common";

const StatutoryReturnPackCodeSchema = z.string().regex(/^[A-Z0-9-]{2,40}$/);
const StatutoryReturnFieldKeySchema = z.string().regex(/^[a-z][a-z0-9_]{1,60}$/);
/** Opaque D126 file id (no storage key or URL). */
const StatutoryReturnFileIdSchema = IdSchema.regex(/^[^:/\\\s]+$/);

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

export const StatutoryReturnFieldSchema = z.strictObject({
  key: StatutoryReturnFieldKeySchema,
  label: z.string().trim().min(1).max(200),
  required: z.boolean(),
  sourceModule: ModuleIdSchema,
});
export type StatutoryReturnField = z.infer<typeof StatutoryReturnFieldSchema>;

/**
 * Versioned country statutory return pack. Packs are global; the server prevents edits
 * once a pack has been used. Demo packs stay labelled until the Owner confirms the figures.
 */
export const StatutoryReturnPackSchema = z
  .strictObject({
    id: IdSchema,
    code: StatutoryReturnPackCodeSchema,
    countryCode: CountryCodeSchema,
    name: NameSchema,
    authority: z.string().trim().min(1).max(200),
    version: z.int().min(1),
    effectiveFrom: IsoDateSchema,
    effectiveTo: IsoDateSchema.nullable(),
    institutionTypes: z.array(InstitutionTypeSchema).min(1).max(8),
    fields: z.array(StatutoryReturnFieldSchema).min(1).max(300),
    source: z.string().trim().min(1).max(500),
    demo: z.boolean(),
    createdAt: UtcDateTimeSchema,
  })
  .refine((pack) => pack.effectiveTo === null || pack.effectiveTo > pack.effectiveFrom, {
    message: "effectiveTo must be after effectiveFrom",
    path: ["effectiveTo"],
  })
  .refine(({ institutionTypes }) => new Set(institutionTypes).size === institutionTypes.length, {
    message: "institutionTypes must be unique",
    path: ["institutionTypes"],
  })
  .refine(({ fields }) => new Set(fields.map(({ key }) => key)).size === fields.length, {
    message: "Field keys must be unique",
    path: ["fields"],
  });
export type StatutoryReturnPack = z.infer<typeof StatutoryReturnPackSchema>;

export const StatutoryReturnRunStatusSchema = z.enum([
  "draft",
  "validating",
  "needs_fixes",
  "ready",
  "submitted",
  "accepted",
  "rejected",
]);
export type StatutoryReturnRunStatus = z.infer<typeof StatutoryReturnRunStatusSchema>;

function hasOutputFile(status: StatutoryReturnRunStatus): boolean {
  return (
    status === "ready" || status === "submitted" || status === "accepted" || status === "rejected"
  );
}

function hasBeenSubmitted(status: StatutoryReturnRunStatus): boolean {
  return status === "submitted" || status === "accepted" || status === "rejected";
}

/**
 * Statutory return run prepared by a person. A person downloads and submits the return;
 * nothing is sent to an authority by itself (A-4). A submitted return is never edited (D140 rule 5).
 */
export const StatutoryReturnRunSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    packId: IdSchema,
    periodLabel: z.string().trim().min(1).max(40),
    status: StatutoryReturnRunStatusSchema,
    preparedByStaffProfileId: IdSchema,
    errorCount: z.int().min(0),
    warningCount: z.int().min(0),
    /** Opaque D126 file id (no storage key or URL). */
    outputFileId: StatutoryReturnFileIdSchema.nullable(),
    submittedByStaffProfileId: IdSchema.nullable(),
    submittedAt: UtcDateTimeSchema.nullable(),
    authorityReference: z.string().trim().min(1).max(100).nullable(),
    rejectionNote: z.string().trim().min(1).max(1000).nullable(),
    ...timestamps,
  })
  .refine((run) => run.status !== "ready" || run.errorCount === 0, {
    message: "ready requires errorCount to be 0",
    path: ["errorCount"],
  })
  .refine((run) => (run.outputFileId !== null) === hasOutputFile(run.status), {
    message: "outputFileId is set iff status is ready, submitted, accepted or rejected",
    path: ["outputFileId"],
  })
  .refine(
    ({ status, submittedByStaffProfileId }) =>
      (submittedByStaffProfileId !== null) === hasBeenSubmitted(status),
    {
      message: "submittedByStaffProfileId is set iff status is submitted, accepted or rejected",
      path: ["submittedByStaffProfileId"],
    },
  )
  .refine((run) => (run.submittedAt !== null) === hasBeenSubmitted(run.status), {
    message: "submittedAt is set iff status is submitted, accepted or rejected",
    path: ["submittedAt"],
  })
  .refine(
    ({ createdAt, submittedAt }) =>
      submittedAt === null || sortableInstant(submittedAt) >= sortableInstant(createdAt),
    {
      message: "submittedAt is before createdAt",
      path: ["submittedAt"],
    },
  )
  .refine((run) => run.authorityReference === null || hasBeenSubmitted(run.status), {
    message: "authorityReference is allowed only when submitted, accepted or rejected",
    path: ["authorityReference"],
  })
  .refine((run) => (run.rejectionNote !== null) === (run.status === "rejected"), {
    message: "rejectionNote is set iff status is rejected",
    path: ["rejectionNote"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type StatutoryReturnRun = z.infer<typeof StatutoryReturnRunSchema>;

export const StatutoryReturnIssueSeveritySchema = z.enum(["error", "warning"]);
export type StatutoryReturnIssueSeverity = z.infer<typeof StatutoryReturnIssueSeveritySchema>;

export const StatutoryReturnIssueKindSchema = z.enum(["missing", "invalid", "inconsistent"]);
export type StatutoryReturnIssueKind = z.infer<typeof StatutoryReturnIssueKindSchema>;

export const StatutoryReturnRecordEntitySchema = z.enum([
  "learner",
  "staff",
  "institution",
  "course",
  "other",
]);
export type StatutoryReturnRecordEntity = z.infer<typeof StatutoryReturnRecordEntitySchema>;

export const StatutoryReturnRecordRefSchema = z.strictObject({
  entity: StatutoryReturnRecordEntitySchema,
  id: IdSchema,
});
export type StatutoryReturnRecordRef = z.infer<typeof StatutoryReturnRecordRefSchema>;

/**
 * Validation or missing-field issue on a statutory return run.
 * `message` names fields and ids only, never personal values (V-2, D140 rule 3).
 */
export const StatutoryReturnIssueSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    runId: IdSchema,
    severity: StatutoryReturnIssueSeveritySchema,
    kind: StatutoryReturnIssueKindSchema,
    fieldKey: StatutoryReturnFieldKeySchema,
    recordRef: StatutoryReturnRecordRefSchema.nullable(),
    message: z.string().trim().min(1).max(500),
    resolvedByStaffProfileId: IdSchema.nullable(),
    resolvedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .refine(
    ({ resolvedByStaffProfileId, resolvedAt }) =>
      (resolvedByStaffProfileId !== null) === (resolvedAt !== null),
    {
      message: "resolvedByStaffProfileId and resolvedAt must be set together",
      path: ["resolvedAt"],
    },
  )
  .refine(
    ({ createdAt, resolvedAt }) =>
      resolvedAt === null || sortableInstant(resolvedAt) >= sortableInstant(createdAt),
    {
      message: "resolvedAt is before createdAt",
      path: ["resolvedAt"],
    },
  );
export type StatutoryReturnIssue = z.infer<typeof StatutoryReturnIssueSchema>;

/** Input for starting a draft statutory return run (M88, NEX-429). */
export const StatutoryReturnRunInputSchema = z.strictObject({
  clientId: z.uuid(),
  packId: IdSchema,
  institutionId: IdSchema,
  periodLabel: z.string().trim().min(1).max(40),
});
export type StatutoryReturnRunInput = z.infer<typeof StatutoryReturnRunInputSchema>;

/**
 * Input for recording that a person submitted a ready statutory return to the authority (M88, A-4, NEX-429).
 */
export const StatutoryReturnSubmitInputSchema = z.strictObject({
  authorityReference: z.string().trim().min(1).max(100).nullable(),
});
export type StatutoryReturnSubmitInput = z.infer<typeof StatutoryReturnSubmitInputSchema>;

/**
 * Input for recording the authority's outcome on a submitted statutory return (M88, D140 rule 5, NEX-429).
 */
export const StatutoryReturnOutcomeInputSchema = z
  .strictObject({
    outcome: z.enum(["accepted", "rejected"]),
    rejectionNote: z.string().trim().min(1).max(1000).nullable(),
  })
  .refine((input) => (input.rejectionNote !== null) === (input.outcome === "rejected"), {
    message: "rejectionNote is set iff outcome is rejected",
    path: ["rejectionNote"],
  });
export type StatutoryReturnOutcomeInput = z.infer<typeof StatutoryReturnOutcomeInputSchema>;
