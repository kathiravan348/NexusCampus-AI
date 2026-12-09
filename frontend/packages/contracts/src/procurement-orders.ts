import { z } from "zod";
import {
  CurrencyCodeSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  UtcDateTimeSchema,
} from "./common";

const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };
const LineNumberSchema = z.int().min(1).max(50);
const NonnegativeMinorUnitsSchema = MinorUnitsSchema.min(0);
const NoteSchema = z.string().trim().min(1).max(300);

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

const lineIssue = { message: "line numbers must be unique" };

export const PurchaseOrderLineSchema = z.strictObject({
  lineNo: LineNumberSchema,
  stockItemId: IdSchema.nullable(),
  description: NoteSchema,
  quantity: z.int().min(1).max(100000),
  unitPrice: NonnegativeMinorUnitsSchema,
});
export type PurchaseOrderLine = z.infer<typeof PurchaseOrderLineSchema>;

/** Raised from an approved requisition. The vendor portal and e-invoicing are outside this contract. */
export const PurchaseOrderSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    number: z.string().regex(/^[A-Z0-9-]{3,30}$/),
    requisitionId: IdSchema,
    vendorId: IdSchema,
    vendorQuoteId: IdSchema.nullable(),
    currency: CurrencyCodeSchema,
    status: z.enum(["draft", "issued", "partially_received", "received", "closed", "cancelled"]),
    lines: z.array(PurchaseOrderLineSchema).min(1).max(50).refine(uniqueLineNumbers, lineIssue),
    totalAmount: NonnegativeMinorUnitsSchema,
    issuedByStaffProfileId: IdSchema.nullable(),
    issuedAt: UtcDateTimeSchema.nullable(),
    cancelReason: NoteSchema.nullable(),
    ...timestamps,
  })
  .refine(
    ({ lines, totalAmount }) =>
      lines.reduce((total, line) => total + line.quantity * line.unitPrice, 0) === totalAmount,
    { message: "totalAmount must equal the sum of line amounts", path: ["totalAmount"] },
  )
  .refine((order) => (order.issuedByStaffProfileId === null) === (order.issuedAt === null), {
    message: "issuedByStaffProfileId and issuedAt must be set together",
    path: ["issuedAt"],
  })
  .refine(
    (order) =>
      order.status === "cancelled" || (order.issuedAt === null) === (order.status === "draft"),
    {
      message: "issuance details do not match the order status",
      path: ["issuedAt"],
    },
  )
  .refine((order) => (order.cancelReason !== null) === (order.status === "cancelled"), {
    message: "cancelReason must be set exactly for cancelled orders",
    path: ["cancelReason"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type PurchaseOrder = z.infer<typeof PurchaseOrderSchema>;

export const GoodsReceiptLineSchema = z
  .strictObject({
    lineNo: LineNumberSchema,
    receivedQuantity: z.int().min(0).max(100000),
    acceptedQuantity: z.int().min(0),
    rejectionNote: NoteSchema.nullable(),
  })
  .refine((line) => line.acceptedQuantity <= line.receivedQuantity, {
    message: "acceptedQuantity cannot exceed receivedQuantity",
    path: ["acceptedQuantity"],
  })
  .refine(
    (line) => (line.rejectionNote !== null) === line.acceptedQuantity < line.receivedQuantity,
    {
      message: "rejectionNote must be set exactly when some quantity was rejected",
      path: ["rejectionNote"],
    },
  );
export type GoodsReceiptLine = z.infer<typeof GoodsReceiptLineSchema>;

/** The server creates M57 `receipt` movements for accepted stock-item quantities. A receipt never edits stock itself. */
export const GoodsReceiptSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    purchaseOrderId: IdSchema,
    storeId: IdSchema,
    receivedByStaffProfileId: IdSchema,
    receivedAt: UtcDateTimeSchema,
    lines: z.array(GoodsReceiptLineSchema).min(1).max(50).refine(uniqueLineNumbers, lineIssue),
    /** Opaque D126 file id. */
    deliveryNoteFileId: IdSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .refine((receipt) => instantAtOrAfter(receipt.createdAt, receipt.receivedAt), {
    message: "createdAt is before receivedAt",
    path: ["createdAt"],
  });
export type GoodsReceipt = z.infer<typeof GoodsReceiptSchema>;

/** Payment runs through M30/Lago later. The invoice carries no bank details. */
export const VendorInvoiceSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    vendorId: IdSchema,
    purchaseOrderId: IdSchema,
    invoiceNumber: z.string().trim().min(1).max(60),
    invoiceDate: IsoDateSchema,
    dueDate: IsoDateSchema,
    currency: CurrencyCodeSchema,
    subtotalAmount: NonnegativeMinorUnitsSchema,
    taxAmount: NonnegativeMinorUnitsSchema,
    totalAmount: NonnegativeMinorUnitsSchema,
    /** Opaque D126 file id. */
    fileId: IdSchema.nullable(),
    status: z.enum(["received", "matched", "mismatch", "approved", "paid", "rejected"]),
    approvedByStaffProfileId: IdSchema.nullable(),
    approvedAt: UtcDateTimeSchema.nullable(),
    rejectionNote: NoteSchema.nullable(),
    ...timestamps,
  })
  .refine((invoice) => invoice.dueDate >= invoice.invoiceDate, {
    message: "dueDate is before invoiceDate",
    path: ["dueDate"],
  })
  .refine((invoice) => invoice.totalAmount === invoice.subtotalAmount + invoice.taxAmount, {
    message: "totalAmount must equal subtotalAmount plus taxAmount",
    path: ["totalAmount"],
  })
  .refine(
    (invoice) =>
      (invoice.approvedByStaffProfileId !== null) ===
      (invoice.status === "approved" || invoice.status === "paid"),
    {
      message: "approvedByStaffProfileId must be set exactly for approved or paid invoices",
      path: ["approvedByStaffProfileId"],
    },
  )
  .refine(
    ({ approvedAt, status }) =>
      (approvedAt !== null) === (status === "approved" || status === "paid"),
    {
      message: "approvedAt must be set exactly for approved or paid invoices",
      path: ["approvedAt"],
    },
  )
  .refine((invoice) => (invoice.rejectionNote !== null) === (invoice.status === "rejected"), {
    message: "rejectionNote must be set exactly for rejected invoices",
    path: ["rejectionNote"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type VendorInvoice = z.infer<typeof VendorInvoiceSchema>;

export const PurchaseThreeWayMatchLineSchema = z.strictObject({
  lineNo: LineNumberSchema,
  orderedQuantity: z.int().min(0),
  acceptedQuantity: z.int().min(0),
  invoicedQuantity: z.int().min(0),
});
export type PurchaseThreeWayMatchLine = z.infer<typeof PurchaseThreeWayMatchLineSchema>;

/** Computed three-way match between a purchase order, its receipts and a vendor invoice, read only. */
export const PurchaseThreeWayMatchSchema = z
  .strictObject({
    purchaseOrderId: IdSchema,
    vendorInvoiceId: IdSchema,
    currency: CurrencyCodeSchema,
    orderedAmount: NonnegativeMinorUnitsSchema,
    receivedAmount: NonnegativeMinorUnitsSchema,
    invoicedAmount: NonnegativeMinorUnitsSchema,
    lines: z
      .array(PurchaseThreeWayMatchLineSchema)
      .min(1)
      .max(50)
      .refine(uniqueLineNumbers, lineIssue),
    result: z.enum(["match", "quantity_mismatch", "price_mismatch"]),
    computedAt: UtcDateTimeSchema,
  })
  .refine(
    (match) =>
      match.result !== "match" ||
      (match.invoicedAmount === match.orderedAmount &&
        match.lines.every(
          (line) =>
            line.orderedQuantity === line.acceptedQuantity &&
            line.orderedQuantity === line.invoicedQuantity,
        )),
    {
      message: "match requires equal line quantities and equal ordered and invoiced amounts",
      path: ["result"],
    },
  );
export type PurchaseThreeWayMatch = z.infer<typeof PurchaseThreeWayMatchSchema>;

export const PurchaseOrderInputSchema = z.strictObject({
  requisitionId: IdSchema,
  vendorQuoteId: IdSchema,
});
export type PurchaseOrderInput = z.infer<typeof PurchaseOrderInputSchema>;

export const PurchaseOrderStatusInputSchema = z
  .strictObject({
    status: z.enum(["issued", "cancelled"]),
    cancelReason: NoteSchema.nullish(),
  })
  .refine((input) => (input.cancelReason != null) === (input.status === "cancelled"), {
    path: ["cancelReason"],
    message: "cancelReason is required only for cancellation",
  });
export type PurchaseOrderStatusInput = z.infer<typeof PurchaseOrderStatusInputSchema>;

export const GoodsReceiptInputSchema = z.strictObject({
  purchaseOrderId: IdSchema,
  storeId: IdSchema,
  receivedAt: UtcDateTimeSchema,
  lines: z.array(GoodsReceiptLineSchema).min(1).max(50).refine(uniqueLineNumbers, lineIssue),
});
export type GoodsReceiptInput = z.infer<typeof GoodsReceiptInputSchema>;

const VendorInvoiceLineInputSchema = z.strictObject({
  lineNo: LineNumberSchema,
  quantity: z.int().min(0).max(100000),
  unitPrice: NonnegativeMinorUnitsSchema,
});

export const VendorInvoiceInputSchema = z
  .strictObject({
    purchaseOrderId: IdSchema,
    invoiceNumber: z.string().trim().min(1).max(60),
    invoiceDate: IsoDateSchema,
    dueDate: IsoDateSchema,
    taxAmount: NonnegativeMinorUnitsSchema,
    lines: z
      .array(VendorInvoiceLineInputSchema)
      .min(1)
      .max(50)
      .refine(uniqueLineNumbers, lineIssue),
  })
  .refine((input) => input.dueDate >= input.invoiceDate, {
    path: ["dueDate"],
    message: "dueDate is before invoiceDate",
  });
export type VendorInvoiceInput = z.infer<typeof VendorInvoiceInputSchema>;

export const VendorInvoiceDecisionInputSchema = z
  .strictObject({
    decision: z.enum(["approved", "rejected"]),
    rejectionNote: NoteSchema.nullish(),
  })
  .refine((input) => (input.rejectionNote != null) === (input.decision === "rejected"), {
    path: ["rejectionNote"],
    message: "rejectionNote is required only for rejection",
  });
export type VendorInvoiceDecisionInput = z.infer<typeof VendorInvoiceDecisionInputSchema>;
