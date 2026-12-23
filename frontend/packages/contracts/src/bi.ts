import { z } from "zod";
import { IdSchema, ModuleIdSchema, NameSchema, TimeZoneSchema, UtcDateTimeSchema } from "./common";
import { FileIdSchema } from "./health";

const trimmed = (max: number) => z.string().trim().min(1).max(max);
const unique = (values: readonly unknown[]) => new Set(values).size === values.length;
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });

export const FieldKeySchema = z.string().regex(/^[a-z][a-zA-Z0-9]{0,63}$/);
export type FieldKey = z.infer<typeof FieldKeySchema>;

export const DatasetFieldTypeSchema = z.enum([
  "string",
  "integer",
  "minor_units",
  "date",
  "datetime",
  "boolean",
  "enum",
]);
export type DatasetFieldType = z.infer<typeof DatasetFieldTypeSchema>;

export const FieldSensitivitySchema = z.enum(["public", "personal", "restricted"]);
export type FieldSensitivity = z.infer<typeof FieldSensitivitySchema>;

const DatasetCodeSchema = z.string().regex(/^[a-z][a-z0-9_]{2,63}$/);

/** Sealed columns (D190, D213) are never listed or named in a report; restricted fields require the module's restricted role (D216 rule 3). */
export const DatasetSchema = z.strictObject({
  code: DatasetCodeSchema,
  moduleId: ModuleIdSchema,
  name: NameSchema,
  fields: z
    .array(
      z.strictObject({
        key: FieldKeySchema,
        labelKey: z.string().regex(/^[a-z][a-zA-Z0-9.]{2,127}$/),
        type: DatasetFieldTypeSchema,
        sensitivity: FieldSensitivitySchema,
      }),
    )
    .min(1)
    .max(200)
    .refine((fields) => unique(fields.map((field) => field.key)), "Field keys must be unique"),
  permission: trimmed(100),
});
export type Dataset = z.infer<typeof DatasetSchema>;

export const ReportFilterSchema = z
  .strictObject({
    field: FieldKeySchema,
    op: z.enum(["eq", "neq", "in", "gte", "lte", "between", "is_null"]),
    value: z.json(),
  })
  .superRefine(({ op, value }, ctx) => {
    if ((op === "is_null") !== (value === null)) {
      issue(ctx, "value", "Null is required iff is_null");
    }
    if (op === "in") {
      if (!Array.isArray(value) || value.length < 1 || value.length > 50) {
        issue(ctx, "value", "in requires an array of 1–50 values");
      }
    } else if (op === "between") {
      if (!Array.isArray(value) || value.length !== 2) {
        issue(ctx, "value", "between requires two values");
      }
    } else if (Array.isArray(value)) {
      issue(ctx, "value", "Arrays require in or between");
    }
  });
export type ReportFilter = z.infer<typeof ReportFilterSchema>;

export const ReportAggregateSchema = z.strictObject({
  field: FieldKeySchema,
  fn: z.enum(["count", "sum", "avg", "min", "max"]),
});
export type ReportAggregate = z.infer<typeof ReportAggregateSchema>;

const reportFields = {
  columns: z.array(FieldKeySchema).min(1).max(30).refine(unique, "Columns must be unique"),
  filters: z.array(ReportFilterSchema).max(10),
  groupBy: z.array(FieldKeySchema).max(3),
  aggregates: z.array(ReportAggregateSchema).max(10),
  sort: z
    .array(z.strictObject({ field: FieldKeySchema, direction: z.enum(["asc", "desc"]) }))
    .max(3),
};

const sharingFields = {
  visibility: z.enum(["private", "shared"]),
  sharedRoleIds: z.array(IdSchema).max(20),
};
const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };

function checkGrouping(report: { columns: string[]; groupBy: string[] }, ctx: z.RefinementCtx) {
  if (!report.groupBy.every((field) => report.columns.includes(field))) {
    issue(ctx, "groupBy", "Grouped fields must be in columns");
  }
}

function checkSharing(
  record: {
    visibility: "private" | "shared";
    sharedRoleIds: string[];
    createdAt: string;
    updatedAt: string;
  },
  ctx: z.RefinementCtx,
) {
  if ((record.visibility === "shared") !== record.sharedRoleIds.length > 0) {
    issue(ctx, "sharedRoleIds", "Roles are required iff shared");
  }
  if (Date.parse(record.updatedAt) < Date.parse(record.createdAt)) {
    issue(ctx, "updatedAt", "updatedAt is before createdAt");
  }
}

/** Runs use the viewer's permissions and row filters, never the owner's (V-1). Every run and export is audited (E-3). */
export const ReportDefinitionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    ownerStaffProfileId: IdSchema,
    name: NameSchema,
    datasetCode: DatasetCodeSchema,
    ...reportFields,
    ...sharingFields,
    ...timestamps,
  })
  .superRefine((report, ctx) => {
    checkGrouping(report, ctx);
    checkSharing(report, ctx);
  });
export type ReportDefinition = z.infer<typeof ReportDefinitionSchema>;

const ExportFormatSchema = z.enum(["csv", "xlsx", "pdf"]);

export const ReportRunSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    reportId: IdSchema,
    requestedByStaffProfileId: IdSchema,
    status: z.enum(["queued", "running", "succeeded", "failed"]),
    format: z.enum(["screen", ...ExportFormatSchema.options]),
    rowCount: z.int().min(0).nullable(),
    fileId: FileIdSchema.nullable(),
    errorCode: trimmed(60).nullable(),
    startedAt: UtcDateTimeSchema.nullable(),
    finishedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((run, ctx) => {
    const succeeded = run.status === "succeeded";
    const failed = run.status === "failed";
    if (succeeded !== (run.rowCount !== null)) issue(ctx, "rowCount", "Set iff succeeded");
    if ((succeeded && run.format !== "screen") !== (run.fileId !== null)) {
      issue(ctx, "fileId", "Set iff succeeded export");
    }
    if (failed !== (run.errorCode !== null)) issue(ctx, "errorCode", "Set iff failed");
    if ((run.status !== "queued") !== (run.startedAt !== null)) {
      issue(ctx, "startedAt", "Set unless queued");
    }
    if ((succeeded || failed) !== (run.finishedAt !== null)) {
      issue(ctx, "finishedAt", "Set iff succeeded or failed");
    }
    if (
      run.startedAt !== null &&
      run.finishedAt !== null &&
      Date.parse(run.finishedAt) < Date.parse(run.startedAt)
    ) {
      issue(ctx, "finishedAt", "finishedAt is before startedAt");
    }
  });
export type ReportRun = z.infer<typeof ReportRunSchema>;

function checkDays(
  schedule: {
    frequency: "daily" | "weekly" | "monthly";
    weekday: number | null;
    dayOfMonth: number | null;
  },
  ctx: z.RefinementCtx,
) {
  if ((schedule.frequency === "weekly") !== (schedule.weekday !== null)) {
    issue(ctx, "weekday", "Set iff weekly");
  }
  if ((schedule.frequency === "monthly") !== (schedule.dayOfMonth !== null)) {
    issue(ctx, "dayOfMonth", "Set iff monthly");
  }
}

/** Recipients are tenant staff only, never outside emails; each receives only what their own permissions allow. */
export const ReportScheduleSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    reportId: IdSchema,
    frequency: z.enum(["daily", "weekly", "monthly"]),
    weekday: z.int().min(0).max(6).nullable(),
    dayOfMonth: z.int().min(1).max(28).nullable(),
    timeOfDay: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    timeZone: TimeZoneSchema,
    recipientStaffProfileIds: z
      .array(IdSchema)
      .min(1)
      .max(20)
      .refine(unique, "Recipients must be unique"),
    format: ExportFormatSchema,
    active: z.boolean(),
    nextRunAt: UtcDateTimeSchema.nullable(),
    createdByStaffProfileId: IdSchema,
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((schedule, ctx) => {
    checkDays(schedule, ctx);
    if (schedule.active !== (schedule.nextRunAt !== null))
      issue(ctx, "nextRunAt", "Set iff active");
  });
export type ReportSchedule = z.infer<typeof ReportScheduleSchema>;

export const DashboardTileSchema = z
  .strictObject({
    id: IdSchema,
    reportId: IdSchema,
    chart: z.enum(["table", "bar", "line", "kpi", "pie"]),
    x: z.int().min(0).max(11),
    y: z.int().min(0),
    w: z.int().min(1).max(12),
    h: z.int().min(1).max(8),
  })
  .refine((tile) => tile.x + tile.w <= 12, {
    path: ["w"],
    message: "Tile exceeds dashboard width",
  });
export type DashboardTile = z.infer<typeof DashboardTileSchema>;

const HttpsOriginSchema = z.string().refine((value) => {
  if (!/^https:\/\/[^/\\?#@\s]+$/.test(value)) return false;
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
}, "Must be an HTTPS origin without a path");

/** An embed shows only public fields to a signed-in viewer of the same tenant. */
export const DashboardSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    ownerStaffProfileId: IdSchema,
    name: NameSchema,
    tiles: z
      .array(DashboardTileSchema)
      .max(24)
      .refine((tiles) => unique(tiles.map((tile) => tile.id)), "Tile ids must be unique"),
    ...sharingFields,
    embed: z
      .strictObject({ enabled: z.boolean(), allowedOrigins: z.array(HttpsOriginSchema).max(5) })
      .refine((embed) => embed.enabled === embed.allowedOrigins.length > 0, {
        path: ["allowedOrigins"],
        message: "Origins are required iff embedding is enabled",
      }),
    ...timestamps,
  })
  .superRefine(checkSharing);
export type Dashboard = z.infer<typeof DashboardSchema>;

/** AI never runs a report itself and never sees sealed or restricted fields (A-3, V-2). */
export const NlReportDraftSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    askedByStaffProfileId: IdSchema,
    question: trimmed(500),
    datasetCode: DatasetCodeSchema,
    draft: z.strictObject(reportFields).superRefine(checkGrouping),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: z.enum(["pending", "accepted", "edited", "rejected"]),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((draft, ctx) => {
    const decided = draft.decision !== "pending";
    if (
      decided !== (draft.decidedByStaffProfileId !== null) ||
      decided !== (draft.decidedAt !== null)
    ) {
      issue(ctx, "decidedAt", "Decider and decidedAt are set iff decided");
    }
  });
export type NlReportDraft = z.infer<typeof NlReportDraftSchema>;

/** A person's answer to an AI draft. Accepting saves it as that person's own private report; nothing is run (D262). */
export const ReportDraftDecisionInputSchema = z.discriminatedUnion("decision", [
  z.strictObject({ decision: z.literal("accepted"), name: NameSchema }),
  z.strictObject({ decision: z.literal("rejected") }),
]);
export type ReportDraftDecisionInput = z.infer<typeof ReportDraftDecisionInputSchema>;

export const ReportScheduleStatusInputSchema = z.strictObject({ active: z.boolean() });
export type ReportScheduleStatusInput = z.infer<typeof ReportScheduleStatusInputSchema>;

/** A result shows at most this many rows; `run.rowCount` says how many there are. */
export const REPORT_RESULT_ROWS = 500;

/**
 * The answer to running a report on screen (D263). Rows are never stored: opening a report again runs it again with the
 * rights the viewer has then. Columns are the grouped fields and totals, or the chosen columns of a plain list.
 */
export const ReportResultSchema = z
  .strictObject({
    run: ReportRunSchema,
    columns: z
      .array(
        z.strictObject({
          field: FieldKeySchema,
          type: DatasetFieldTypeSchema,
          fn: ReportAggregateSchema.shape.fn.nullable(),
        }),
      )
      .min(1)
      .max(40),
    rows: z
      .array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])))
      .max(REPORT_RESULT_ROWS),
  })
  .superRefine(({ run, columns, rows }, ctx) => {
    if (run.status !== "succeeded" || run.format !== "screen") {
      issue(ctx, "run", "Only a finished run on screen has rows");
    }
    if (rows.length !== Math.min(run.rowCount ?? 0, REPORT_RESULT_ROWS)) {
      issue(ctx, "rows", "Rows do not match rowCount");
    }
    if (rows.some((row) => row.length !== columns.length)) {
      issue(ctx, "rows", "Every row has one cell per column");
    }
  });
export type ReportResult = z.infer<typeof ReportResultSchema>;
export type ReportCell = ReportResult["rows"][number][number];

/** A report file can be opened for this many days; then it is deleted (D264). */
export const REPORT_FILE_DAYS = 7;

export const ReportExportInputSchema = z.strictObject({ format: ExportFormatSchema });
export type ReportExportInput = z.infer<typeof ReportExportInputSchema>;

/** True while the file of a finished export still exists. */
export const hasReportFile = (run: ReportRun, now: number): boolean =>
  run.fileId !== null &&
  run.finishedAt !== null &&
  now < Date.parse(run.finishedAt) + REPORT_FILE_DAYS * 86_400_000;

/** What a person sends to make or change their own report; owner, sharing and times are the server's (D265). */
export const ReportInputSchema = z
  .strictObject({ name: NameSchema, datasetCode: DatasetCodeSchema, ...reportFields })
  .superRefine(checkGrouping);
export type ReportInput = z.infer<typeof ReportInputSchema>;

/** Only numbers can be added up or averaged. */
export const canTotal = (type: DatasetFieldType, fn: ReportAggregate["fn"]): boolean =>
  (fn !== "sum" && fn !== "avg") || type === "integer" || type === "minor_units";

/** Whom a report can be shared with or sent to: names and ids only (D266). */
const NamedSchema = z.strictObject({ id: IdSchema, name: NameSchema });
export const ReportAudienceSchema = z.strictObject({
  roles: z.array(NamedSchema),
  staff: z.array(NamedSchema),
});
export type ReportAudience = z.infer<typeof ReportAudienceSchema>;

/** No roles makes the report private again. */
export const ReportSharingInputSchema = z.strictObject({
  sharedRoleIds: sharingFields.sharedRoleIds.refine(unique, "Roles must be unique"),
});
export type ReportSharingInput = z.infer<typeof ReportSharingInputSchema>;

const ScheduleShape = ReportScheduleSchema.shape;
/** What a person sends to make or change a schedule; the next time and whether it runs are the server's. */
export const ReportScheduleInputSchema = z
  .strictObject({
    reportId: ScheduleShape.reportId,
    frequency: ScheduleShape.frequency,
    weekday: ScheduleShape.weekday,
    dayOfMonth: ScheduleShape.dayOfMonth,
    timeOfDay: ScheduleShape.timeOfDay,
    timeZone: ScheduleShape.timeZone,
    recipientStaffProfileIds: ScheduleShape.recipientStaffProfileIds,
    format: ScheduleShape.format,
  })
  .superRefine(checkDays);
export type ReportScheduleInput = z.infer<typeof ReportScheduleInputSchema>;

/** What a person sends to make or change their own dashboard; the server places the tiles in this order (D267). */
export const DashboardInputSchema = z.strictObject({
  name: NameSchema,
  tiles: z
    .array(
      z.strictObject({
        reportId: IdSchema,
        chart: DashboardTileSchema.shape.chart,
        wide: z.boolean(),
      }),
    )
    .max(24),
});
export type DashboardInput = z.infer<typeof DashboardInputSchema>;

/** The websites that may show a dashboard; none turns embedding off (D268). */
export const DashboardEmbedInputSchema = z.strictObject({
  allowedOrigins: z
    .array(HttpsOriginSchema.refine((origin) => !origin.includes("*"), "No wildcards"))
    .max(5)
    .refine(unique, "Addresses must be unique"),
});
export type DashboardEmbedInput = z.infer<typeof DashboardEmbedInputSchema>;
