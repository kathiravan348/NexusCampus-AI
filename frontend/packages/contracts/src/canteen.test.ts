import { describe, expect, it } from "vitest";
import {
  DailyMenuInputSchema,
  MenuItemInputSchema,
  MealPlanInputSchema,
  MealPlanStatusInputSchema,
  PreOrderInputSchema,
  PosSaleInputSchema,
  ForecastDecisionInputSchema,
  DailyMenuSchema,
  DemandForecastSchema,
  MealPlanSchema,
  MenuItemSchema,
  PosSaleRefundInputSchema,
  PosSaleRefundSchema,
  PosSaleSchema,
  PreOrderSchema,
  type DailyMenu,
  type DemandForecast,
  type MealPlan,
  type MenuItem,
  type PosSale,
  type PreOrder,
} from "./canteen";

type Schema = { parse: (v: unknown) => unknown; safeParse: (v: unknown) => { success: boolean } };

const pasta: MenuItem = {
  id: "mi-1",
  tenantId: "ten-ax",
  name: "Vegetable pasta bake",
  category: "main",
  price: 6_000,
  currency: "INR",
  allergenTags: ["milk", "gluten"],
  dietTags: ["vegetarian"],
  active: true,
  createdAt: "2026-06-01T04:00:00Z",
  updatedAt: "2026-06-01T04:00:00Z",
};

const lunch: DailyMenu = {
  id: "dm-1",
  tenantId: "ten-ax",
  campusId: "cmp-1",
  date: "2026-12-18",
  service: "lunch",
  itemIds: ["mi-1", "mi-2"],
  publishedAt: "2026-12-15T10:00:00Z",
};

const plan: MealPlan = {
  id: "mp-1",
  tenantId: "ten-ax",
  learnerId: "lrn-1",
  name: "Weekday lunch",
  services: ["lunch"],
  startsOn: "2026-12-01",
  endsOn: "2027-03-31",
  price: 450_000,
  currency: "INR",
  status: "active",
};

const placed: PreOrder = {
  id: "po-1",
  tenantId: "ten-ax",
  learnerId: "lrn-1",
  dailyMenuId: "dm-1",
  itemIds: ["mi-2"],
  status: "placed",
  placedByPersonId: "gdn-1",
  createdAt: "2026-12-16T15:00:00Z",
  updatedAt: "2026-12-16T15:00:00Z",
};

const walletSale: PosSale = {
  id: "ps-1",
  tenantId: "ten-ax",
  campusId: "cmp-1",
  buyerKind: "learner",
  buyerRefId: "rp-learner-1",
  lines: [
    { itemId: "mi-1", quantity: 1, unitPrice: 6_000 },
    { itemId: "mi-3", quantity: 2, unitPrice: 1_000 },
  ],
  total: 8_000,
  currency: "INR",
  payment: "wallet",
  walletEntryId: "we-2",
  allergyOverride: null,
  at: "2026-12-18T06:00:00Z",
  clientId: "8293a4b5-c6d7-4ef2-b304-7f8091a2b3c4",
  deviceId: "dev-till-1",
  recordedByStaffProfileId: "sp-till",
};

const cashGuest: PosSale = {
  ...walletSale,
  id: "ps-2",
  buyerKind: "guest",
  buyerRefId: null,
  lines: [{ itemId: "mi-3", quantity: 1, unitPrice: 1_000 }],
  total: 1_000,
  payment: "cash",
  walletEntryId: null,
  clientId: "93a4b5c6-d7e8-4f03-8415-8091a2b3c4d5",
};

const forecast: DemandForecast = {
  id: "df-1",
  tenantId: "ten-ax",
  dailyMenuId: "dm-1",
  aiGenerated: true,
  lines: [{ itemId: "mi-1", expectedPortions: 220 }],
  expectedWastePortions: 12,
  reasons: [
    "Same menu sold 230 portions on each of the last three Fridays",
    "Year 10 is on a trip",
  ],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt: "2026-12-17T10:00:00Z",
};

describe("canteen contracts accept the M54 records", () => {
  it.each<[string, Schema, unknown]>([
    ["a vegetarian main with milk and gluten", MenuItemSchema, pasta],
    ["a lunch menu", DailyMenuSchema, lunch],
    ["a weekday lunch plan", MealPlanSchema, plan],
    ["a placed pre-order", PreOrderSchema, placed],
    [
      "a pre-order refused for allergy",
      PreOrderSchema,
      { ...placed, id: "po-2", status: "refused_allergy" },
    ],
    ["a two-line wallet sale", PosSaleSchema, walletSale],
    ["a cash guest sale", PosSaleSchema, cashGuest],
    [
      "an override sale",
      PosSaleSchema,
      {
        ...walletSale,
        id: "ps-3",
        allergyOverride: { reason: "Guardian confirmed by phone", byStaffProfileId: "sp-2" },
      },
    ],
    ["a pending forecast", DemandForecastSchema, forecast],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("canteen contracts reject unsafe records", () => {
  it.each<[string, Schema, Record<string, unknown>]>([
    ["extra keys", MenuItemSchema, { ...pasta, calories: 540 }],
    ["a duplicate allergen tag", MenuItemSchema, { ...pasta, allergenTags: ["milk", "milk"] }],
    ["an unknown diet tag", MenuItemSchema, { ...pasta, dietTags: ["keto"] }],
    ["an empty menu", DailyMenuSchema, { ...lunch, itemIds: [] }],
    ["a plan ending before it starts", MealPlanSchema, { ...plan, endsOn: "2026-11-30" }],
    ["a wrong total", PosSaleSchema, { ...walletSale, total: 7_000 }],
    ["a wallet sale without entry", PosSaleSchema, { ...walletSale, walletEntryId: null }],
    ["a cash sale with an entry", PosSaleSchema, { ...cashGuest, walletEntryId: "we-9" }],
    ["a guest with a buyer id", PosSaleSchema, { ...cashGuest, buyerRefId: "rp-1" }],
    [
      "quantity 0",
      PosSaleSchema,
      { ...cashGuest, lines: [{ itemId: "mi-3", quantity: 0, unitPrice: 1_000 }], total: 0 },
    ],
    [
      "an override without reason",
      PosSaleSchema,
      { ...walletSale, allergyOverride: { reason: "", byStaffProfileId: "sp-2" } },
    ],
    ["6 reasons", DemandForecastSchema, { ...forecast, reasons: ["a", "b", "c", "d", "e", "f"] }],
    [
      "a decided forecast without decider",
      DemandForecastSchema,
      { ...forecast, decision: "accepted", decidedAt: "2026-12-17T11:00:00Z" },
    ],
    ["aiGenerated false", DemandForecastSchema, { ...forecast, aiGenerated: false }],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

it("validates strict inputs and preserves stored invariants", () => {
  const menu = {
    campusId: lunch.campusId,
    date: lunch.date,
    service: lunch.service,
    itemIds: lunch.itemIds,
  };
  expect(DailyMenuInputSchema.safeParse(menu).success).toBe(true);
  expect(DailyMenuInputSchema.safeParse(lunch).success).toBe(false);
  const item = {
    name: pasta.name,
    category: pasta.category,
    price: pasta.price,
    currency: pasta.currency,
    allergenTags: pasta.allergenTags,
    dietTags: pasta.dietTags,
    active: pasta.active,
  };
  expect(MenuItemInputSchema.safeParse(item).success).toBe(true);
  expect(MenuItemInputSchema.safeParse(pasta).success).toBe(false);
  const meal = {
    learnerId: plan.learnerId,
    name: plan.name,
    services: plan.services,
    startsOn: plan.startsOn,
    endsOn: plan.endsOn,
    price: plan.price,
    currency: plan.currency,
  };
  expect(MealPlanInputSchema.safeParse(meal).success).toBe(true);
  expect(MealPlanInputSchema.safeParse({ ...meal, endsOn: "2020-01-01" }).success).toBe(false);
  expect(MealPlanStatusInputSchema.safeParse({ status: "paused" }).success).toBe(true);
  expect(
    PreOrderInputSchema.safeParse({
      learnerId: placed.learnerId,
      dailyMenuId: placed.dailyMenuId,
      itemIds: placed.itemIds,
    }).success,
  ).toBe(true);
  const sale = {
    campusId: walletSale.campusId,
    buyerKind: walletSale.buyerKind,
    buyerRefId: walletSale.buyerRefId,
    lines: walletSale.lines,
    total: walletSale.total,
    currency: walletSale.currency,
    payment: walletSale.payment,
    at: walletSale.at,
    clientId: walletSale.clientId,
    deviceId: "device",
    overrideReason: null,
  };
  expect(PosSaleInputSchema.safeParse(sale).success).toBe(true);
  expect(PosSaleInputSchema.safeParse({ ...sale, total: -1 }).success).toBe(false);
  expect(PosSaleInputSchema.safeParse({ ...sale, deviceId: null }).success).toBe(false);
  const learnerSale = { ...sale, buyerKind: "learner", buyerRefId: "profile" };
  expect(PosSaleInputSchema.safeParse({ ...learnerSale, preOrderId: "order" }).success).toBe(true);
  expect(PosSaleInputSchema.safeParse({ ...learnerSale, preOrderId: null }).success).toBe(true);
  for (const buyer of [
    { buyerKind: "guest", buyerRefId: null },
    { buyerKind: "staff", buyerRefId: "profile" },
  ]) {
    const result = PosSaleInputSchema.safeParse({ ...sale, ...buyer, preOrderId: "order" });
    expect(result.error?.issues.map((row) => row.path.join("."))).toEqual(["preOrderId"]);
  }
  expect(
    ForecastDecisionInputSchema.safeParse({ decision: "edited", lines: forecast.lines }).success,
  ).toBe(true);
  expect(
    ForecastDecisionInputSchema.safeParse({ decision: "accepted", lines: forecast.lines }).success,
  ).toBe(false);
});

it("checks refund and void rows and inputs", () => {
  const line = { itemId: "item", quantity: 2, unitPrice: 100 };
  const row = {
    id: "refund",
    tenantId: "tenant",
    saleId: "sale",
    kind: "refund",
    lines: [line],
    total: 200,
    currency: "INR",
    reason: "quality",
    walletEntryId: null,
    recordedByStaffProfileId: "staff",
    at: "2026-12-22T06:00:00Z",
  };
  expect(PosSaleRefundSchema.safeParse(row).success).toBe(true);
  expect(PosSaleRefundSchema.safeParse({ ...row, total: 100 }).success).toBe(false);
  expect(PosSaleRefundSchema.safeParse({ ...row, note: "text" }).success).toBe(false);
  const valid = (input: unknown) => PosSaleRefundInputSchema.safeParse(input).success;
  expect(valid({ kind: "void", reason: "duplicate" })).toBe(true);
  expect(valid({ kind: "void", reason: "duplicate", lines: [line] })).toBe(false);
  expect(valid({ kind: "refund", reason: "quality", lines: [line] })).toBe(true);
  expect(valid({ kind: "refund", reason: "quality" })).toBe(false);
  expect(valid({ kind: "refund", reason: "quality", lines: [] })).toBe(false);
  expect(valid({ kind: "refund", reason: "quality", lines: [line, line] })).toBe(false);
  expect(
    valid({ kind: "refund", reason: "quality", lines: [line, { ...line, unitPrice: 50 }] }),
  ).toBe(true);
  expect(valid({ kind: "refund", reason: "Free text", lines: [line] })).toBe(false);
});
