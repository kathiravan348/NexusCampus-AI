import { z } from "zod";
import { AcademicCodeSchema } from "./academics";
import {
  CurrencyCodeSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  NameSchema,
} from "./common";
import { FeeInvoiceLineSchema, FeeInvoiceSchema, FeePaymentSchema, FeeRefundSchema } from "./fees";

/** M18 fee work (NEX-807): invoices of one plan instalment, refunds and the printed receipt. */

const runFields = {
  feePlanId: IdSchema,
  instalmentCode: AcademicCodeSchema,
  /** Exactly one of the two: every learner of a class, or one learner. */
  classGroupId: IdSchema.nullable(),
  learnerId: IdSchema.nullable(),
};
const oneTarget = (run: { classGroupId: string | null; learnerId: string | null }) =>
  (run.classGroupId === null) !== (run.learnerId === null);
const oneTargetIssue = { message: "Choose one class or one learner", path: ["classGroupId"] };

/** `POST /fee-invoices/preview`: works the invoices out and stores nothing. */
export const FeeInvoiceRunInputSchema = z.strictObject(runFields).refine(oneTarget, oneTargetIssue);
export type FeeInvoiceRunInput = z.infer<typeof FeeInvoiceRunInputSchema>;

/** `POST /fee-invoices`: the same run, with what the preview showed; another result is refused with 409. */
export const FeeInvoicePostInputSchema = z
  .strictObject({
    ...runFields,
    count: z.int().min(1).max(300),
    total: MinorUnitsSchema.min(0),
  })
  .refine(oneTarget, oneTargetIssue);
export type FeeInvoicePostInput = z.infer<typeof FeeInvoicePostInputSchema>;

export const FeeInvoiceRunRowSchema = z.strictObject({
  learnerId: IdSchema,
  learnerNumber: z.string(),
  lines: z.array(FeeInvoiceLineSchema),
  total: MinorUnitsSchema.min(0),
  /** The learner has an invoice for this instalment already and gets no second one. */
  billed: z.boolean(),
});
export type FeeInvoiceRunRow = z.infer<typeof FeeInvoiceRunRowSchema>;

export const FeeInvoiceRunSchema = z.strictObject({
  currency: CurrencyCodeSchema,
  issuedOn: IsoDateSchema,
  dueOn: IsoDateSchema,
  rows: z.array(FeeInvoiceRunRowSchema),
});
export type FeeInvoiceRun = z.infer<typeof FeeInvoiceRunSchema>;

export const FeeInvoicePostResultSchema = z.strictObject({ invoices: z.array(FeeInvoiceSchema) });
export type FeeInvoicePostResult = z.infer<typeof FeeInvoicePostResultSchema>;

/** `POST /fee-refunds`: at most what is left of a received payment. */
export const FeeRefundInputSchema = z.strictObject({
  paymentId: FeeRefundSchema.shape.paymentId,
  amount: FeeRefundSchema.shape.amount,
  reason: FeeRefundSchema.shape.reason,
});
export type FeeRefundInput = z.infer<typeof FeeRefundInputSchema>;

/** `POST /fee-refunds/{id}/decide`: requested → approved or rejected; approved → paid or rejected. */
export const FeeRefundDecisionInputSchema = z.strictObject({
  status: z.enum(["approved", "rejected", "paid"]),
});
export type FeeRefundDecisionInput = z.infer<typeof FeeRefundDecisionInputSchema>;

/** `GET /fee-payments/{id}/receipt`. Names are personal data (V-7): shown and printed, never stored here. */
export const FeeReceiptSchema = z.strictObject({
  payment: FeePaymentSchema,
  institutionName: NameSchema,
  lines: z.array(
    z.strictObject({
      invoiceNumber: z.string(),
      learnerNumber: z.string(),
      /** `null` for staff who may not read learners. */
      learnerName: z.string().nullable(),
      /** `null` when the split of an old payment was not kept (D287). */
      amount: MinorUnitsSchema.min(1).nullable(),
    }),
  ),
  /** Refunds of this payment that were paid out. */
  refunded: MinorUnitsSchema.min(0),
});
export type FeeReceipt = z.infer<typeof FeeReceiptSchema>;
