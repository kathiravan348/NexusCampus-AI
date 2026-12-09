import { z } from "zod";
import { IdSchema, IsoDateSchema, UtcDateTimeSchema } from "./common";

const timestamps = {
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
};

function sortableInstant(value: string) {
  // UTC timestamps can omit seconds or include fractions finer than milliseconds.
  const [time = "", fraction = ""] = value.slice(0, -1).split(".");
  return `${time.padEnd(19, ":00")}.${fraction.replace(/0+$/, "")}`;
}

function gte(later: string, earlier: string) {
  return sortableInstant(later) >= sortableInstant(earlier);
}

function timestampsInOrder({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) {
  return gte(updatedAt, createdAt);
}

const timestampIssue = {
  message: "updatedAt is before createdAt",
  path: ["updatedAt"],
};

const NoteSchema = z.string().trim().min(1).max(300).nullable();

export const StockCountStatusSchema = z.enum([
  "planned",
  "counting",
  "submitted",
  "approved",
  "cancelled",
]);
export type StockCountStatus = z.infer<typeof StockCountStatusSchema>;

function isSubmittedOrApproved(status: StockCountStatus) {
  return status === "submitted" || status === "approved";
}

/**
 * Stock count session for a store (M57).
 * Approval creates `count_correction` movements on the server; the count never edits stock
 * by itself.
 */
export const StockCountSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    storeId: IdSchema,
    status: StockCountStatusSchema,
    scheduledOn: IsoDateSchema,
    startedAt: UtcDateTimeSchema.nullable(),
    submittedByStaffProfileId: IdSchema.nullable(),
    submittedAt: UtcDateTimeSchema.nullable(),
    approvedByStaffProfileId: IdSchema.nullable(),
    approvedAt: UtcDateTimeSchema.nullable(),
    ...timestamps,
  })
  .refine(
    (c) =>
      c.status === "cancelled" ||
      (c.status === "planned" ? c.startedAt === null : c.startedAt !== null),
    {
      message: "startedAt is null when planned and set when counting, submitted or approved",
      path: ["startedAt"],
    },
  )
  .refine((c) => (c.submittedByStaffProfileId !== null) === isSubmittedOrApproved(c.status), {
    message: "submittedByStaffProfileId is set iff status is submitted or approved",
    path: ["submittedByStaffProfileId"],
  })
  .refine((c) => (c.submittedAt !== null) === isSubmittedOrApproved(c.status), {
    message: "submittedAt is set iff status is submitted or approved",
    path: ["submittedAt"],
  })
  .refine(
    (c) => c.submittedAt === null || c.startedAt === null || gte(c.submittedAt, c.startedAt),
    {
      message: "submittedAt is before startedAt",
      path: ["submittedAt"],
    },
  )
  .refine((c) => (c.approvedByStaffProfileId !== null) === (c.status === "approved"), {
    message: "approvedByStaffProfileId is set iff status is approved",
    path: ["approvedByStaffProfileId"],
  })
  .refine((c) => (c.approvedAt !== null) === (c.status === "approved"), {
    message: "approvedAt is set iff status is approved",
    path: ["approvedAt"],
  })
  .refine(
    (c) =>
      c.approvedByStaffProfileId === null ||
      c.approvedByStaffProfileId !== c.submittedByStaffProfileId,
    {
      message: "approvedByStaffProfileId cannot equal submittedByStaffProfileId",
      path: ["approvedByStaffProfileId"],
    },
  )
  .refine(
    (c) => c.approvedAt === null || c.submittedAt === null || gte(c.approvedAt, c.submittedAt),
    {
      message: "approvedAt is before submittedAt",
      path: ["approvedAt"],
    },
  )
  .refine(timestampsInOrder, timestampIssue);
export type StockCount = z.infer<typeof StockCountSchema>;

export const StockCountInputSchema = z.strictObject({
  storeId: IdSchema,
  scheduledOn: IsoDateSchema,
});
export type StockCountInput = z.infer<typeof StockCountInputSchema>;

export const StockCountStatusInputSchema = z.strictObject({
  status: StockCountStatusSchema.exclude(["planned"]),
});
export type StockCountStatusInput = z.infer<typeof StockCountStatusInputSchema>;

/** L2 outbox record keyed by `clientId` for offline stock count line replay. */
export const StockCountLineSchema = z
  .strictObject({
    id: IdSchema,
    clientId: z.uuid(),
    tenantId: IdSchema,
    stockCountId: IdSchema,
    stockItemId: IdSchema,
    expectedQuantity: z.int().min(0),
    countedQuantity: z.int().min(0),
    variance: z.int(),
    note: NoteSchema,
    countedByStaffProfileId: IdSchema,
    countedAt: UtcDateTimeSchema,
    createdAt: UtcDateTimeSchema,
  })
  .refine((line) => line.variance === line.countedQuantity - line.expectedQuantity, {
    message: "variance must equal countedQuantity minus expectedQuantity",
    path: ["variance"],
  })
  .refine((line) => line.variance === 0 || line.note !== null, {
    message: "note is required when variance is non-zero",
    path: ["note"],
  })
  .refine((line) => gte(line.createdAt, line.countedAt), {
    message: "createdAt is before countedAt",
    path: ["createdAt"],
  });
export type StockCountLine = z.infer<typeof StockCountLineSchema>;

export const StockCountLineInputSchema = z.strictObject({
  clientId: z.uuid(),
  stockCountId: IdSchema,
  stockItemId: IdSchema,
  countedQuantity: z.int().min(0),
  note: NoteSchema,
  countedAt: UtcDateTimeSchema,
});
export type StockCountLineInput = z.infer<typeof StockCountLineInputSchema>;

export const AssetAuditStatusSchema = z.enum(["open", "closed"]);
export type AssetAuditStatus = z.infer<typeof AssetAuditStatusSchema>;

export const AssetAuditSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    status: AssetAuditStatusSchema,
    startedOn: IsoDateSchema,
    closedOn: IsoDateSchema.nullable(),
    ...timestamps,
  })
  .refine((audit) => (audit.closedOn !== null) === (audit.status === "closed"), {
    message: "closedOn is set iff status is closed",
    path: ["closedOn"],
  })
  .refine((audit) => audit.closedOn === null || audit.closedOn >= audit.startedOn, {
    message: "closedOn is before startedOn",
    path: ["closedOn"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type AssetAudit = z.infer<typeof AssetAuditSchema>;

export const AssetAuditResultSchema = z.enum(["found", "missing", "damaged", "moved"]);
export type AssetAuditResult = z.infer<typeof AssetAuditResultSchema>;

export const AssetAuditLineSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    assetAuditId: IdSchema,
    assetId: IdSchema,
    result: AssetAuditResultSchema,
    foundLocationText: z.string().trim().min(1).max(200).nullable(),
    note: NoteSchema,
    /** Opaque D126 file id only — no storage key or URL (D140 rule 6). */
    photoFileId: IdSchema.nullable(),
    checkedByStaffProfileId: IdSchema,
    checkedAt: UtcDateTimeSchema,
  })
  .refine((line) => (line.foundLocationText !== null) === (line.result === "moved"), {
    message: "foundLocationText is set iff result is moved",
    path: ["foundLocationText"],
  })
  .refine(
    (line) => (line.result !== "missing" && line.result !== "damaged") || line.note !== null,
    {
      message: "note is required when result is missing or damaged",
      path: ["note"],
    },
  );
export type AssetAuditLine = z.infer<typeof AssetAuditLineSchema>;

export const StockReorderDecisionSchema = z.enum(["pending", "accepted", "edited", "rejected"]);
export type StockReorderDecision = z.infer<typeof StockReorderDecisionSchema>;

/**
 * AI-generated stock reorder suggestion with plain-words reasons and a person's decision (M57).
 * A person decides; a suggestion never raises a requisition or order by itself (A-4, A-5,
 * D140 rule 2).
 */
export const StockReorderSuggestionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    storeId: IdSchema,
    stockItemId: IdSchema,
    /** Always labelled as AI output (AGENTS §7). */
    aiGenerated: z.literal(true),
    suggestedQuantity: z.int().min(1).max(100_000),
    reasons: z.array(z.string().trim().min(1).max(300)).min(1).max(5),
    createdAt: UtcDateTimeSchema,
    decision: StockReorderDecisionSchema,
    decidedQuantity: z.int().min(1).max(100_000).nullable(),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
  })
  .refine((s) => (s.decidedQuantity !== null) === (s.decision === "edited"), {
    message: "decidedQuantity is set iff decision is edited",
    path: ["decidedQuantity"],
  })
  .refine((s) => (s.decidedByStaffProfileId !== null) === (s.decision !== "pending"), {
    message: "decidedByStaffProfileId is set iff decision is not pending",
    path: ["decidedByStaffProfileId"],
  })
  .refine((s) => (s.decidedAt !== null) === (s.decision !== "pending"), {
    message: "decidedAt is set iff decision is not pending",
    path: ["decidedAt"],
  })
  .refine((s) => s.decidedAt === null || gte(s.decidedAt, s.createdAt), {
    message: "decidedAt is before createdAt",
    path: ["decidedAt"],
  });
export type StockReorderSuggestion = z.infer<typeof StockReorderSuggestionSchema>;

export const StockReorderDecisionInputSchema = z
  .strictObject({
    decision: StockReorderDecisionSchema.exclude(["pending"]),
    decidedQuantity: z.int().min(1).max(100_000).nullable(),
  })
  .refine((s) => (s.decidedQuantity !== null) === (s.decision === "edited"), {
    message: "An edited decision requires a quantity",
    path: ["decidedQuantity"],
  });
export type StockReorderDecisionInput = z.infer<typeof StockReorderDecisionInputSchema>;
