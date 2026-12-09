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

const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };
const LineNumberSchema = z.int().min(1).max(50);

function instantAtOrAfter(later: string, earlier: string) {
  // Compare UTC timestamps without truncating fractional seconds to milliseconds.
  const [laterTime = "", laterFraction = ""] = later.slice(0, -1).split(".");
  const [earlierTime = "", earlierFraction = ""] = earlier.slice(0, -1).split(".");
  if (laterTime !== earlierTime) return laterTime > earlierTime;

  const precision = Math.max(laterFraction.length, earlierFraction.length);
  return laterFraction.padEnd(precision, "0") >= earlierFraction.padEnd(precision, "0");
}

function timestampsInOrder({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) {
  return instantAtOrAfter(updatedAt, createdAt);
}

const timestampIssue = { message: "updatedAt is before createdAt", path: ["updatedAt"] };

function uniqueLineNumbers(lines: readonly { lineNo: number }[]) {
  return new Set(lines.map(({ lineNo }) => lineNo)).size === lines.length;
}

/** A vendor record carries only masked bank and tax identifiers and no provider secrets. */
export const VendorSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    name: NameSchema,
    code: z.string().regex(/^[A-Z0-9-]{2,20}$/),
    contactName: NameSchema.nullable(),
    contactEmail: EmailSchema.nullable(),
    phone: z.string().trim().max(30).nullable(),
    taxIdLast4: z
      .string()
      .regex(/^[A-Z0-9]{4}$/)
      .nullable(),
    bankAccountLast4: z
      .string()
      .regex(/^[0-9]{4}$/)
      .nullable(),
    einvoiceProviderKey: z
      .string()
      .regex(/^[a-z0-9_]{2,40}$/)
      .nullable(),
    externalRef: z.string().trim().min(1).max(100).nullable(),
    status: z.enum(["active", "blocked"]),
    ...timestamps,
  })
  .refine(timestampsInOrder, timestampIssue);
export type Vendor = z.infer<typeof VendorSchema>;

export const PurchaseRequisitionLineSchema = z.strictObject({
  lineNo: LineNumberSchema,
  stockItemId: IdSchema.nullable(),
  description: z.string().trim().min(1).max(300),
  quantity: z.int().min(1).max(100000),
  estimatedUnitCost: MinorUnitsSchema.min(0),
});
export type PurchaseRequisitionLine = z.infer<typeof PurchaseRequisitionLineSchema>;

export const PurchaseRequisitionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    number: z.string().regex(/^[A-Z0-9-]{3,30}$/),
    requestedByStaffProfileId: IdSchema,
    purpose: z.string().trim().min(1).max(500),
    currency: CurrencyCodeSchema,
    status: z.enum(["draft", "submitted", "approved", "rejected", "cancelled"]),
    lines: z.array(PurchaseRequisitionLineSchema).min(1).max(50).refine(uniqueLineNumbers, {
      message: "line numbers must be unique",
    }),
    submittedAt: UtcDateTimeSchema.nullable(),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    decisionNote: z.string().trim().min(1).max(500).nullable(),
    ...timestamps,
  })
  .refine((r) => (r.submittedAt !== null) === (r.status !== "draft"), {
    message: "submittedAt is required for every status except draft",
    path: ["submittedAt"],
  })
  .refine(
    (r) =>
      (r.decidedByStaffProfileId !== null) === (r.status === "approved" || r.status === "rejected"),
    {
      message: "decidedByStaffProfileId must be set exactly for approved or rejected requisitions",
      path: ["decidedByStaffProfileId"],
    },
  )
  .refine((r) => (r.decidedAt !== null) === (r.status === "approved" || r.status === "rejected"), {
    message: "decidedAt must be set exactly for approved or rejected requisitions",
    path: ["decidedAt"],
  })
  .refine((r) => r.decidedByStaffProfileId !== r.requestedByStaffProfileId, {
    message: "the person who decides must differ from the requester",
    path: ["decidedByStaffProfileId"],
  })
  .refine(
    (r) =>
      r.decidedAt === null ||
      r.submittedAt === null ||
      instantAtOrAfter(r.decidedAt, r.submittedAt),
    { message: "decidedAt is before submittedAt", path: ["decidedAt"] },
  )
  .refine((r) => r.status !== "rejected" || r.decisionNote !== null, {
    message: "decisionNote is required for rejected requisitions",
    path: ["decisionNote"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type PurchaseRequisition = z.infer<typeof PurchaseRequisitionSchema>;

export const VendorQuoteLineSchema = z.strictObject({
  lineNo: LineNumberSchema,
  unitPrice: MinorUnitsSchema.min(0),
  leadTimeDays: z.int().min(0).max(365).nullable(),
});
export type VendorQuoteLine = z.infer<typeof VendorQuoteLineSchema>;

export const VendorQuoteSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    requisitionId: IdSchema,
    vendorId: IdSchema,
    quoteRef: z.string().trim().min(1).max(60),
    currency: CurrencyCodeSchema,
    validUntil: IsoDateSchema,
    lines: z.array(VendorQuoteLineSchema).min(1).max(50).refine(uniqueLineNumbers, {
      message: "line numbers must be unique",
    }),
    /** The server checks the sum of unit prices multiplied by their requisition quantities. */
    totalAmount: MinorUnitsSchema.min(0),
    /** Opaque D126 file id. */
    fileId: IdSchema.nullable(),
    receivedAt: UtcDateTimeSchema,
    ...timestamps,
  })
  .refine(timestampsInOrder, timestampIssue);
export type VendorQuote = z.infer<typeof VendorQuoteSchema>;

/** A person decides. The AI comparison never picks a vendor or raises a purchase order by itself (A-4, A-5). */
export const ProcurementQuoteComparisonSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    requisitionId: IdSchema,
    aiGenerated: z.literal(true),
    rankedQuoteIds: z
      .array(IdSchema)
      .min(2)
      .max(10)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "ranked quote ids must be unique",
      }),
    recommendedQuoteId: IdSchema,
    reasons: z.array(z.string().trim().min(1).max(300)).min(1).max(5),
    createdAt: UtcDateTimeSchema,
    decision: z.enum(["pending", "accepted", "overridden", "rejected"]),
    chosenQuoteId: IdSchema.nullable(),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
  })
  .refine((c) => c.recommendedQuoteId === c.rankedQuoteIds[0], {
    message: "recommendedQuoteId must be first in rankedQuoteIds",
    path: ["recommendedQuoteId"],
  })
  .refine((c) => (c.chosenQuoteId !== null) === (c.decision === "overridden"), {
    message: "chosenQuoteId must be set exactly for overridden comparisons",
    path: ["chosenQuoteId"],
  })
  .refine(
    (c) =>
      c.chosenQuoteId === null ||
      (c.chosenQuoteId !== c.recommendedQuoteId && c.rankedQuoteIds.includes(c.chosenQuoteId)),
    {
      message: "chosenQuoteId must be a ranked quote other than the recommendation",
      path: ["chosenQuoteId"],
    },
  )
  .refine((c) => (c.decidedByStaffProfileId !== null) === (c.decision !== "pending"), {
    message: "decidedByStaffProfileId is required for every decision except pending",
    path: ["decidedByStaffProfileId"],
  })
  .refine((c) => (c.decidedAt !== null) === (c.decision !== "pending"), {
    message: "decidedAt is required for every decision except pending",
    path: ["decidedAt"],
  })
  .refine((c) => c.decidedAt === null || instantAtOrAfter(c.decidedAt, c.createdAt), {
    message: "decidedAt is before createdAt",
    path: ["decidedAt"],
  });
export type ProcurementQuoteComparison = z.infer<typeof ProcurementQuoteComparisonSchema>;

export const PurchaseRequisitionInputSchema = z.strictObject({
  purpose: z.string().trim().min(1).max(500),
  currency: CurrencyCodeSchema,
  lines: z.array(PurchaseRequisitionLineSchema).min(1).max(50).refine(uniqueLineNumbers, {
    message: "line numbers must be unique",
  }),
});
export type PurchaseRequisitionInput = z.infer<typeof PurchaseRequisitionInputSchema>;

export const PurchaseRequisitionStatusInputSchema = z.strictObject({
  status: z.enum(["submitted", "cancelled"]),
});
export type PurchaseRequisitionStatusInput = z.infer<typeof PurchaseRequisitionStatusInputSchema>;

export const PurchaseRequisitionDecisionInputSchema = z
  .strictObject({
    decision: z.enum(["approved", "rejected"]),
    note: z.string().trim().min(1).max(500).nullish(),
  })
  .refine((input) => input.decision !== "rejected" || input.note != null, {
    path: ["note"],
    message: "note is required for rejection",
  });
export type PurchaseRequisitionDecisionInput = z.infer<
  typeof PurchaseRequisitionDecisionInputSchema
>;

export const VendorQuoteInputSchema = z.strictObject({
  requisitionId: IdSchema,
  vendorId: IdSchema,
  quoteRef: z.string().trim().min(1).max(60),
  validUntil: IsoDateSchema,
  lines: z.array(VendorQuoteLineSchema).min(1).max(50).refine(uniqueLineNumbers, {
    message: "line numbers must be unique",
  }),
});
export type VendorQuoteInput = z.infer<typeof VendorQuoteInputSchema>;

export const ProcurementQuoteComparisonDecisionInputSchema = z
  .strictObject({
    decision: z.enum(["accepted", "overridden", "rejected"]),
    chosenQuoteId: IdSchema.nullish(),
  })
  .refine((input) => (input.chosenQuoteId != null) === (input.decision === "overridden"), {
    path: ["chosenQuoteId"],
    message: "chosenQuoteId is required only for an override",
  });
export type ProcurementQuoteComparisonDecisionInput = z.infer<
  typeof ProcurementQuoteComparisonDecisionInputSchema
>;
