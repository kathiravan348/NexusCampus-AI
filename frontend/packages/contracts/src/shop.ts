import { z } from "zod";
import {
  CurrencyCodeSchema,
  IdSchema,
  MinorUnitsSchema,
  NameSchema,
  UtcDateTimeSchema,
} from "./common";

/**
 * M55 campus shop contracts (NEX-501, D192 rule 3): uniforms, books and kits with size / colour variants that point at
 * M57 stock items, guardian online orders, offline till sales and returns (L2), and AI restock suggestions a person
 * accepts (A-3…A-5). Money is integer minor units; online payments keep the provider reference only. The `Shop` prefix
 * keeps these apart from the M43 academy store (`store.ts`).
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const checkTimestamps = (ctx: z.RefinementCtx, v: { createdAt: string; updatedAt: string }) => {
  if (at(v.updatedAt) < at(v.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
};
const PriceSchema = MinorUnitsSchema.min(0);
const lineTotal = (lines: readonly { quantity: number; unitPrice: number }[]) =>
  lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);

export const ShopCategorySchema = z.enum([
  "uniform",
  "books",
  "stationery",
  "kit",
  "sports",
  "other",
]);
export type ShopCategory = z.infer<typeof ShopCategorySchema>;

export const ShopProductSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    /** Null means every campus. */
    campusId: IdSchema.nullable(),
    name: NameSchema,
    category: ShopCategorySchema,
    gradeLevels: z
      .array(trimmed(20))
      .max(20)
      .refine((values) => new Set(values).size === values.length, {
        message: "gradeLevels must be unique",
      }),
    active: z.boolean(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((product, ctx) => checkTimestamps(ctx, product));
export type ShopProduct = z.infer<typeof ShopProductSchema>;

export const ShopVariantSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  productId: IdSchema,
  label: trimmed(40),
  sku: z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,31}$/, { message: "Uppercase SKU, A–Z 0–9 and -" }),
  price: PriceSchema,
  currency: CurrencyCodeSchema,
  /** M57 stock item; null for made-to-order. */
  stockItemId: IdSchema.nullable(),
  /** M57 inventory store the shop sells from; needs a stock item. Null when not linked. */
  stockStoreId: IdSchema.nullable(),
  active: z.boolean(),
});
export type ShopVariant = z.infer<typeof ShopVariantSchema>;

export const ShopOrderLineSchema = z.strictObject({
  variantId: IdSchema,
  quantity: z.int().min(1).max(20),
  unitPrice: PriceSchema,
});
export type ShopOrderLine = z.infer<typeof ShopOrderLineSchema>;

export const ShopOrderStatusSchema = z.enum(["placed", "paid", "ready", "collected", "cancelled"]);
export type ShopOrderStatus = z.infer<typeof ShopOrderStatusSchema>;

export const ShopOrderPaymentSchema = z.enum(["wallet", "online", "cash_on_collection"]);
export type ShopOrderPayment = z.infer<typeof ShopOrderPaymentSchema>;

const PAID_STATUSES = new Set<ShopOrderStatus>(["paid", "ready", "collected"]);

/** A guardian's online order, collected on campus. */
export const ShopOrderSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    campusId: IdSchema,
    learnerId: IdSchema.nullable(),
    placedByPersonId: IdSchema,
    lines: z.array(ShopOrderLineSchema).min(1).max(30),
    total: PriceSchema,
    currency: CurrencyCodeSchema,
    status: ShopOrderStatusSchema,
    payment: ShopOrderPaymentSchema,
    /** Set iff paid from the wallet and the order is paid or later. */
    walletEntryId: IdSchema.nullable(),
    /** Set iff paid online and the order is paid or later. */
    providerReference: trimmed(100).nullable(),
    /** Set iff `collected`. */
    collectedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((order, ctx) => {
    if (lineTotal(order.lines) !== order.total)
      issue(ctx, "total", "total must equal the sum of the lines");
    const paid = PAID_STATUSES.has(order.status);
    if ((paid && order.payment === "wallet") !== (order.walletEntryId !== null)) {
      issue(ctx, "walletEntryId", "walletEntryId is set iff a paid wallet order");
    }
    if ((paid && order.payment === "online") !== (order.providerReference !== null)) {
      issue(ctx, "providerReference", "providerReference is set iff a paid online order");
    }
    if ((order.status === "collected") !== (order.collectedAt !== null)) {
      issue(ctx, "collectedAt", "collectedAt is set iff collected");
    }
    checkTimestamps(ctx, order);
  });
export type ShopOrder = z.infer<typeof ShopOrderSchema>;

export const ShopSaleLineSchema = z.strictObject({
  variantId: IdSchema,
  /** 1–20 on a sale, −20…−1 on a return. */
  quantity: z.int().min(-20).max(20),
  unitPrice: PriceSchema,
});
export type ShopSaleLine = z.infer<typeof ShopSaleLineSchema>;

/** A till sale or return (L2, append-only). A return is a new entry pointing at the sale it refunds. */
export const ShopSaleSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    campusId: IdSchema,
    kind: z.enum(["sale", "return"]),
    /** Set iff `return`. */
    returnsSaleId: IdSchema.nullable(),
    lines: z.array(ShopSaleLineSchema).min(1).max(30),
    /** Σ quantity × unitPrice; negative only for a return. */
    total: MinorUnitsSchema,
    currency: CurrencyCodeSchema,
    payment: z.enum(["wallet", "cash"]),
    /** Set iff paid from (or refunded to) the wallet. */
    walletEntryId: IdSchema.nullable(),
    at: UtcDateTimeSchema,
    clientId: z.uuid(),
    deviceId: IdSchema.nullable(),
    recordedByStaffProfileId: IdSchema,
  })
  .superRefine((sale, ctx) => {
    const isReturn = sale.kind === "return";
    if (isReturn !== (sale.returnsSaleId !== null))
      issue(ctx, "returnsSaleId", "returnsSaleId is set iff a return");
    if (sale.returnsSaleId === sale.id) issue(ctx, "returnsSaleId", "A sale cannot return itself");
    if (sale.lines.some((line) => (isReturn ? line.quantity >= 0 : line.quantity <= 0))) {
      issue(ctx, "lines", "Sale quantities are positive and return quantities negative");
    }
    if (lineTotal(sale.lines) !== sale.total)
      issue(ctx, "total", "total must equal the sum of the lines");
    if ((sale.payment === "wallet") !== (sale.walletEntryId !== null)) {
      issue(ctx, "walletEntryId", "walletEntryId is set iff paid from the wallet");
    }
  });
export type ShopSale = z.infer<typeof ShopSaleSchema>;

export const RestockDecisionSchema = z.enum(["pending", "accepted", "edited", "rejected"]);
export type RestockDecision = z.infer<typeof RestockDecisionSchema>;

/** AI restock suggestion from sales, stock and the term calendar; a person decides (A-3…A-5). */
export const RestockSuggestionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    campusId: IdSchema,
    aiGenerated: z.literal(true),
    lines: z
      .array(z.strictObject({ variantId: IdSchema, suggestedQuantity: z.int().min(1).max(5000) }))
      .min(1)
      .max(40),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: RestockDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((suggestion, ctx) => {
    const decided = suggestion.decision !== "pending";
    if (
      decided !== (suggestion.decidedByStaffProfileId !== null) ||
      decided !== (suggestion.decidedAt !== null)
    ) {
      issue(ctx, "decidedAt", "decider and decidedAt are set iff the suggestion is decided");
    }
    if (suggestion.decidedAt !== null && at(suggestion.decidedAt) < at(suggestion.createdAt)) {
      issue(ctx, "decidedAt", "decidedAt is before createdAt");
    }
  });
export type RestockSuggestion = z.infer<typeof RestockSuggestionSchema>;

export const ShopProductInputSchema = z.strictObject(ShopProductSchema.shape).omit({
  id: true,
  tenantId: true,
  createdAt: true,
  updatedAt: true,
});
export type ShopProductInput = z.infer<typeof ShopProductInputSchema>;
export const ShopProductPatchSchema = ShopProductInputSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
);
export type ShopProductPatch = z.infer<typeof ShopProductPatchSchema>;
export const ShopVariantInputSchema = ShopVariantSchema.omit({
  id: true,
  tenantId: true,
  productId: true,
}).extend({ stockStoreId: IdSchema.nullable().optional() });
export type ShopVariantInput = z.infer<typeof ShopVariantInputSchema>;
export const ShopVariantPatchSchema = ShopVariantInputSchema.pick({
  price: true,
  active: true,
  label: true,
  stockStoreId: true,
})
  .partial()
  .refine((value) => Object.keys(value).length > 0);
export type ShopVariantPatch = z.infer<typeof ShopVariantPatchSchema>;
export const ShopOrderInputSchema = z
  .strictObject({
    campusId: IdSchema,
    learnerId: IdSchema.nullable(),
    lines: z
      .array(ShopOrderLineSchema.omit({ unitPrice: true }))
      .min(1)
      .max(30),
    payment: ShopOrderPaymentSchema,
    providerReference: ShopOrderSchema.shape.providerReference,
  })
  .refine((value) => (value.payment === "online") === (value.providerReference !== null), {
    path: ["providerReference"],
  });
export type ShopOrderInput = z.infer<typeof ShopOrderInputSchema>;
export const ShopOrderStatusInputSchema = z.strictObject({
  status: z.enum(["ready", "collected", "cancelled"]),
});
export type ShopOrderStatusInput = z.infer<typeof ShopOrderStatusInputSchema>;
export const ShopSaleInputSchema = z
  .strictObject(ShopSaleSchema.shape)
  .omit({
    id: true,
    tenantId: true,
    walletEntryId: true,
    recordedByStaffProfileId: true,
  })
  .extend({
    walletId: IdSchema.nullable(),
    deviceId: IdSchema,
  })
  .superRefine((sale, ctx) => {
    if ((sale.payment === "wallet") !== (sale.walletId !== null))
      issue(ctx, "walletId", "walletId is set iff paid from the wallet");
    const isReturn = sale.kind === "return";
    if (isReturn !== (sale.returnsSaleId !== null))
      issue(ctx, "returnsSaleId", "returnsSaleId is set iff a return");
    if (sale.lines.some((line) => (isReturn ? line.quantity >= 0 : line.quantity <= 0)))
      issue(ctx, "lines", "Sale quantities are positive and return quantities negative");
    if (lineTotal(sale.lines) !== sale.total)
      issue(ctx, "total", "total must equal the sum of the lines");
  });
export type ShopSaleInput = z.infer<typeof ShopSaleInputSchema>;
export const RestockDecisionInputSchema = z
  .strictObject({
    decision: z.enum(["accepted", "edited", "rejected"]),
    lines: RestockSuggestionSchema.shape.lines.optional(),
  })
  .refine((value) => (value.decision === "edited") === (value.lines !== undefined), {
    path: ["lines"],
  });
export type RestockDecisionInput = z.infer<typeof RestockDecisionInputSchema>;
