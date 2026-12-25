import { z } from "zod";
import { CurrencyCodeSchema, IdSchema, UtcDateTimeSchema } from "./common";
import { CustomFieldKeySchema } from "./forms";
import { MessageKeySchema } from "./studio";

export const ImportEntitySchema = z.enum([
  "learner",
  "guardian",
  "staff",
  "enrolment",
  "fee_balance",
  "mark",
]);
export type ImportEntity = z.infer<typeof ImportEntitySchema>;

export const importFields: Record<ImportEntity, readonly string[]> = {
  learner: [
    "learnerNumber",
    "legalName",
    "dateOfBirth",
    "admissionDate",
    "phone?",
    "email?",
    "classCode?",
  ],
  guardian: ["learnerNumber", "legalName", "phone", "email?"],
  staff: ["staffEmail", "employeeNumber", "employmentType", "startDate"],
  enrolment: ["classCode", "className", "programCode", "academicYear", "capacity?"],
  fee_balance: [
    "invoiceNumber",
    "learnerNumber",
    "feeHeadCode",
    "amountMinor",
    "currency",
    "dueOn",
  ],
  mark: ["learnerNumber", "subjectCode", "score"],
};
export const ImportPreviewInputSchema = z.strictObject({
  content: z.string().min(1).max(2000000),
  headers: z.array(z.string()).max(64).optional(),
  targets: z.array(z.string().nullable()).max(64).optional(),
});
export type ImportPreviewInput = z.infer<typeof ImportPreviewInputSchema>;
export const ImportPreviewSchema = z.strictObject({
  headers: z.array(z.string().min(1).max(120)).min(1).max(64),
  totalRows: z.int().positive(),
  errorRows: z.int().nonnegative().nullable(),
});
export const ImportSourceFormatSchema = z.enum(["csv", "xlsx"]);
export type ImportSourceFormat = z.infer<typeof ImportSourceFormatSchema>;

export const ImportJobStatusSchema = z.enum([
  "uploaded",
  "mapped",
  "dry_run_ready",
  "importing",
  "completed",
  "failed",
  "rolled_back",
]);
export type ImportJobStatus = z.infer<typeof ImportJobStatusSchema>;

const ImportFileNameSchema = z
  .string()
  .min(1)
  .max(200)
  .refine(
    (name) => {
      const trimmed = name.trim();
      return (
        trimmed.length > 0 &&
        trimmed !== "." &&
        trimmed !== ".." &&
        !/[/:\\]/.test(name) &&
        [...name].every((character) => character.charCodeAt(0) >= 32)
      );
    },
    { message: "fileName must be a plain file name" },
  );

/** Input for registering an import job; id, tenant, status and timestamps are server-set. */
export const ImportJobInputSchema = z.strictObject({
  entity: ImportEntitySchema,
  fileName: ImportFileNameSchema,
  sourceFormat: ImportSourceFormatSchema,
});
export type ImportJobInput = z.infer<typeof ImportJobInputSchema>;

export const ImportJobSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    entity: ImportEntitySchema,
    fileName: ImportFileNameSchema,
    sourceFormat: ImportSourceFormatSchema,
    templateVersion: z.int().min(1),
    status: ImportJobStatusSchema,
    totalRows: z.int().nonnegative(),
    validRows: z.int().nonnegative(),
    errorRows: z.int().nonnegative(),
    createdByStaffProfileId: IdSchema,
    rollbackUntil: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .refine((job) => job.validRows + job.errorRows <= job.totalRows, {
    message: "Valid and error rows cannot exceed total rows",
    path: ["totalRows"],
  })
  .refine((job) => (job.rollbackUntil !== null) === (job.status === "completed"), {
    message: "rollbackUntil is set exactly when the import is completed",
    path: ["rollbackUntil"],
  })
  .refine((job) => Date.parse(job.updatedAt) >= Date.parse(job.createdAt), {
    message: "updatedAt is before createdAt",
    path: ["updatedAt"],
  });
export type ImportJob = z.infer<typeof ImportJobSchema>;

export const ImportTransformSchema = z.enum([
  "none",
  "trim",
  "upper",
  "lower",
  "date_dmy",
  "date_mdy",
  "phone_in",
  "split_name",
]);
export type ImportTransform = z.infer<typeof ImportTransformSchema>;

const FIELD_PATH = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)?$/;
const CUSTOM_PREFIX = "custom:";
const MappingTargetSchema = z
  .string()
  .refine(
    (value) =>
      FIELD_PATH.test(value) ||
      (value.startsWith(CUSTOM_PREFIX) &&
        CustomFieldKeySchema.safeParse(value.slice(CUSTOM_PREFIX.length)).success),
    { message: "Target must be a field path or a custom field key prefixed with custom:" },
  );

const MappedColumnSchema = z.strictObject({
  sourceHeader: z.string().min(1).max(120),
  /** Null skips the source column. */
  target: MappingTargetSchema.nullable(),
  transform: ImportTransformSchema,
});

export const ColumnMappingSchema = z
  .strictObject({
    jobId: IdSchema,
    columns: z.array(MappedColumnSchema).min(1).max(200),
  })
  .refine(
    ({ columns }) => {
      const targets = columns.map(({ target }) => target).filter((target) => target !== null);
      return new Set(targets).size === targets.length;
    },
    { message: "Mapping targets must be unique", path: ["columns"] },
  );
export type ColumnMapping = z.infer<typeof ColumnMappingSchema>;

export const ImportRowIssueSeveritySchema = z.enum(["error", "warning"]);
export type ImportRowIssueSeverity = z.infer<typeof ImportRowIssueSeveritySchema>;

export const ImportRowIssueSchema = z.strictObject({
  rowNumber: z.int().min(1),
  column: z.string().min(1).max(120).nullable(),
  severity: ImportRowIssueSeveritySchema,
  code: z.string().regex(/^[a-z_]{3,40}$/),
  /** Catalogue message key (e.g. `m09.import.required`). Keep imported cell values out of issues (V-7). */
  messageKey: MessageKeySchema,
});
export type ImportRowIssue = z.infer<typeof ImportRowIssueSchema>;

export const DryRunReportSchema = z.strictObject({
  jobId: IdSchema,
  issues: z.array(ImportRowIssueSchema).max(1000),
  truncated: z.boolean(),
  wouldCreate: z.int().nonnegative(),
  wouldUpdate: z.int().nonnegative(),
});
export type DryRunReport = z.infer<typeof DryRunReportSchema>;

export const ImportApplyInputSchema = z.strictObject({
  content: z.string().min(1).max(2000000),
  accept: z.array(z.int().min(2)).min(1).max(1000).optional(),
});
export type ImportApplyInput = z.infer<typeof ImportApplyInputSchema>;
export const ImportApplySchema = z.strictObject({
  accepted: z.array(z.int().min(2)).max(1000),
  issues: z.array(ImportRowIssueSchema).max(1000),
  rejected: z.array(z.record(z.string(), z.string())).max(1000),
});
export type ImportApplyResult = z.infer<typeof ImportApplySchema>;

/** One class, or (all `null`) the learners without a class in this year. Numbers only, never names (NEX-809). */
export const ImportClassTotalsSchema = z.strictObject({
  classGroupId: IdSchema.nullable(),
  code: z.string().nullable(),
  name: z.string().nullable(),
  learners: z.int().nonnegative(),
  balances: z.array(z.strictObject({ currency: CurrencyCodeSchema, amount: z.int().positive() })),
});
export type ImportClassTotals = z.infer<typeof ImportClassTotalsSchema>;

/** Class sizes and open balances, to compare with the old system. */
export const ImportComparisonSchema = z.strictObject({
  academicYearId: IdSchema,
  /** False when the viewer may not read fees there; the balances are empty then. */
  balancesShown: z.boolean(),
  classes: z.array(ImportClassTotalsSchema),
});
export type ImportComparison = z.infer<typeof ImportComparisonSchema>;
