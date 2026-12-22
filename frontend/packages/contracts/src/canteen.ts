import { z } from "zod";
import {
  CurrencyCodeSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  NameSchema,
  UtcDateTimeSchema,
} from "./common";
import { AllergenTagSchema } from "./health";

/**
 * M54 canteen & meal plan contracts (NEX-500, D192): menu items tagged with the 14 allergens, daily menus, meal plans,
 * pre-orders, offline POS sales paid from the M56 wallet (L3) with allergy checks at the till, and an AI demand and
 * waste forecast that a person accepts before it changes an order (A-3…A-5). Money is integer minor units.
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const checkTimestamps = (ctx: z.RefinementCtx, v: { createdAt: string; updatedAt: string }) => {
  if (at(v.updatedAt) < at(v.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
};
const uniqueArray = <T extends z.ZodType>(item: T, min: number, max: number) =>
  z
    .array(item)
    .min(min)
    .max(max)
    .refine((values) => new Set(values).size === values.length, {
      message: "Values must be unique",
    });
const PriceSchema = MinorUnitsSchema.min(0);

export const MenuCategorySchema = z.enum(["main", "side", "snack", "drink", "dessert"]);
export type MenuCategory = z.infer<typeof MenuCategorySchema>;

export const DietTagSchema = z.enum([
  "vegetarian",
  "vegan",
  "halal",
  "kosher",
  "jain",
  "no_onion_garlic",
]);
export type DietTag = z.infer<typeof DietTagSchema>;

export const MenuItemSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    name: NameSchema,
    category: MenuCategorySchema,
    price: PriceSchema,
    currency: CurrencyCodeSchema,
    allergenTags: uniqueArray(AllergenTagSchema, 0, 14),
    dietTags: uniqueArray(DietTagSchema, 0, 6),
    active: z.boolean(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((item, ctx) => checkTimestamps(ctx, item));
export type MenuItem = z.infer<typeof MenuItemSchema>;

export const MealServiceSchema = z.enum(["breakfast", "lunch", "snack", "dinner"]);
export type MealService = z.infer<typeof MealServiceSchema>;

export const DailyMenuSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  campusId: IdSchema,
  date: IsoDateSchema,
  service: MealServiceSchema,
  itemIds: uniqueArray(IdSchema, 1, 40),
  publishedAt: UtcDateTimeSchema.nullable(),
});
export type DailyMenu = z.infer<typeof DailyMenuSchema>;

export const MealPlanSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    name: trimmed(80),
    services: uniqueArray(MealServiceSchema, 1, 4),
    startsOn: IsoDateSchema,
    endsOn: IsoDateSchema,
    price: PriceSchema,
    currency: CurrencyCodeSchema,
    status: z.enum(["active", "paused", "ended"]),
  })
  .refine((plan) => plan.endsOn >= plan.startsOn, {
    message: "endsOn is before startsOn",
    path: ["endsOn"],
  });
export type MealPlan = z.infer<typeof MealPlanSchema>;

export const PreOrderStatusSchema = z.enum(["placed", "collected", "cancelled", "refused_allergy"]);
export type PreOrderStatus = z.infer<typeof PreOrderStatusSchema>;

export const PreOrderSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    dailyMenuId: IdSchema,
    itemIds: z.array(IdSchema).min(1).max(10),
    status: PreOrderStatusSchema,
    placedByPersonId: IdSchema,
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((order, ctx) => checkTimestamps(ctx, order));
export type PreOrder = z.infer<typeof PreOrderSchema>;

export const PosSaleLineSchema = z.strictObject({
  itemId: IdSchema,
  quantity: z.int().min(1).max(20),
  unitPrice: PriceSchema,
});
export type PosSaleLine = z.infer<typeof PosSaleLineSchema>;

export const PosPaymentSchema = z.enum(["wallet", "cash", "meal_plan"]);
export type PosPayment = z.infer<typeof PosPaymentSchema>;

/**
 * A till sale (L3, append-only). The till checks the buyer's M61 allergen tags offline and refuses a match unless a
 * person overrides with a reason; the build seals that reason and audits every override.
 */
export const PosSaleSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    campusId: IdSchema,
    buyerKind: z.enum(["learner", "staff", "guest"]),
    /** Role profile id; set iff not a guest. */
    buyerRefId: IdSchema.nullable(),
    lines: z.array(PosSaleLineSchema).min(1).max(20),
    /** Σ quantity × unitPrice. */
    total: PriceSchema,
    currency: CurrencyCodeSchema,
    payment: PosPaymentSchema,
    /** Set iff paid from the wallet. */
    walletEntryId: IdSchema.nullable(),
    allergyOverride: z
      .strictObject({ reason: trimmed(300), byStaffProfileId: IdSchema })
      .nullable(),
    at: UtcDateTimeSchema,
    clientId: z.uuid(),
    deviceId: IdSchema.nullable(),
    recordedByStaffProfileId: IdSchema,
  })
  .superRefine((sale, ctx) => {
    if ((sale.buyerKind === "guest") === (sale.buyerRefId !== null)) {
      issue(ctx, "buyerRefId", "buyerRefId is set iff the buyer is not a guest");
    }
    const sum = sale.lines.reduce((acc, line) => acc + line.quantity * line.unitPrice, 0);
    if (sum !== sale.total) issue(ctx, "total", "total must equal the sum of the lines");
    if ((sale.payment === "wallet") !== (sale.walletEntryId !== null)) {
      issue(ctx, "walletEntryId", "walletEntryId is set iff paid from the wallet");
    }
  });
export type PosSale = z.infer<typeof PosSaleSchema>;

/** A fixed list: free text here could hold health data (V-2). */
export const PosRefundReasonSchema = z.enum(["wrong_item", "quality", "duplicate", "other"]);
export type PosRefundReason = z.infer<typeof PosRefundReasonSchema>;

/**
 * An append-only correction of a sale, which itself never changes. A `void` takes back the whole sale on the day it
 * was made; a `refund` takes back some of its items.
 */
export const PosSaleRefundSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    saleId: IdSchema,
    kind: z.enum(["refund", "void"]),
    lines: z.array(PosSaleLineSchema).min(1).max(20),
    /** Σ quantity × unitPrice. */
    total: PriceSchema,
    currency: CurrencyCodeSchema,
    reason: PosRefundReasonSchema,
    /** The wallet credit; null for cash, meal plan and zero totals. */
    walletEntryId: IdSchema.nullable(),
    recordedByStaffProfileId: IdSchema,
    at: UtcDateTimeSchema,
  })
  .superRefine((refund, ctx) => {
    const sum = refund.lines.reduce((acc, line) => acc + line.quantity * line.unitPrice, 0);
    if (sum !== refund.total) issue(ctx, "total", "total must equal the sum of the lines");
  });
export type PosSaleRefund = z.infer<typeof PosSaleRefundSchema>;

export const ForecastDecisionSchema = z.enum(["pending", "accepted", "edited", "rejected"]);
export type ForecastDecision = z.infer<typeof ForecastDecisionSchema>;

/**
 * AI demand and waste forecast for one service. Reasons come from past sales, attendance and the calendar only,
 * never from health data. A person decides before it changes an order.
 */
export const DemandForecastSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    dailyMenuId: IdSchema,
    aiGenerated: z.literal(true),
    lines: z
      .array(z.strictObject({ itemId: IdSchema, expectedPortions: z.int().min(0).max(5000) }))
      .min(1)
      .max(40),
    expectedWastePortions: z.int().min(0),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: ForecastDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((forecast, ctx) => {
    const decided = forecast.decision !== "pending";
    if (
      decided !== (forecast.decidedByStaffProfileId !== null) ||
      decided !== (forecast.decidedAt !== null)
    ) {
      issue(ctx, "decidedAt", "decider and decidedAt are set iff the forecast is decided");
    }
    if (forecast.decidedAt !== null && at(forecast.decidedAt) < at(forecast.createdAt)) {
      issue(ctx, "decidedAt", "decidedAt is before createdAt");
    }
  });
export type DemandForecast = z.infer<typeof DemandForecastSchema>;

export const MenuItemInputSchema = z.strictObject(MenuItemSchema.shape).omit({
  id: true,
  tenantId: true,
  createdAt: true,
  updatedAt: true,
});
export type MenuItemInput = z.infer<typeof MenuItemInputSchema>;

export const DailyMenuInputSchema = DailyMenuSchema.omit({
  id: true,
  tenantId: true,
  publishedAt: true,
});
export type DailyMenuInput = z.infer<typeof DailyMenuInputSchema>;

export const MealPlanInputSchema = z
  .strictObject(MealPlanSchema.shape)
  .omit({ id: true, tenantId: true, status: true })
  .refine((plan) => plan.endsOn >= plan.startsOn, {
    message: "endsOn is before startsOn",
    path: ["endsOn"],
  });
export type MealPlanInput = z.infer<typeof MealPlanInputSchema>;

export const MealPlanStatusInputSchema = z.strictObject({ status: MealPlanSchema.shape.status });
export type MealPlanStatusInput = z.infer<typeof MealPlanStatusInputSchema>;

export const PreOrderInputSchema = z.strictObject(PreOrderSchema.shape).pick({
  learnerId: true,
  dailyMenuId: true,
  itemIds: true,
});
export type PreOrderInput = z.infer<typeof PreOrderInputSchema>;

export const PosSaleInputSchema = z
  .strictObject(PosSaleSchema.shape)
  .omit({
    id: true,
    tenantId: true,
    walletEntryId: true,
    recordedByStaffProfileId: true,
    allergyOverride: true,
  })
  .extend({
    deviceId: IdSchema,
    overrideReason: trimmed(300).nullable(),
    /** The learner's placed pre-order this sale collects; not stored on the sale. */
    preOrderId: IdSchema.nullable().optional(),
  })
  .superRefine((sale, ctx) => {
    if ((sale.buyerKind === "guest") === (sale.buyerRefId !== null)) {
      issue(ctx, "buyerRefId", "Invalid buyer");
    }
    if (sale.preOrderId != null && sale.buyerKind !== "learner") {
      issue(ctx, "preOrderId", "Only a learner can collect a pre-order");
    }
    if (sale.lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0) !== sale.total) {
      issue(ctx, "total", "Invalid total");
    }
  });
export type PosSaleInput = z.infer<typeof PosSaleInputSchema>;

export const PosSaleRefundInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("void"), reason: PosRefundReasonSchema }),
  z.strictObject({
    kind: z.literal("refund"),
    reason: PosRefundReasonSchema,
    lines: z
      .array(PosSaleLineSchema)
      .min(1)
      .max(20)
      .refine(
        (lines) =>
          new Set(lines.map((line) => JSON.stringify([line.itemId, line.unitPrice]))).size ===
          lines.length,
        { message: "Each item and price once" },
      ),
  }),
]);
export type PosSaleRefundInput = z.infer<typeof PosSaleRefundInputSchema>;

export const ForecastDecisionInputSchema = z.discriminatedUnion("decision", [
  z.strictObject({ decision: z.literal("accepted") }),
  z.strictObject({ decision: z.literal("rejected") }),
  z.strictObject({ decision: z.literal("edited"), lines: DemandForecastSchema.shape.lines }),
]);
export type ForecastDecisionInput = z.infer<typeof ForecastDecisionInputSchema>;
