import { describe, expect, it } from "vitest";
import {
  ShopProductInputSchema,
  ShopProductPatchSchema,
  ShopVariantInputSchema,
  ShopVariantPatchSchema,
  ShopOrderInputSchema,
  ShopOrderStatusInputSchema,
  ShopSaleInputSchema,
  RestockDecisionInputSchema,
  RestockSuggestionSchema,
  ShopOrderSchema,
  ShopProductSchema,
  ShopSaleSchema,
  ShopVariantSchema,
  type RestockSuggestion,
  type ShopOrder,
  type ShopProduct,
  type ShopSale,
  type ShopVariant,
} from "./shop";

it("validates strict shop write inputs", () => {
  const product = {
    campusId: null,
    name: "Book",
    category: "books",
    gradeLevels: [],
    active: true,
  };
  expect(ShopProductInputSchema.safeParse(product).success).toBe(true);
  expect(ShopProductInputSchema.safeParse({ ...product, id: "forged" }).success).toBe(false);
  expect(ShopProductPatchSchema.safeParse({}).success).toBe(false);
  expect(ShopProductPatchSchema.safeParse({ active: false }).success).toBe(true);
  expect(
    ShopVariantInputSchema.safeParse({
      label: "Book",
      sku: "BOOK",
      price: 100,
      currency: "GBP",
      stockItemId: null,
      active: true,
    }).success,
  ).toBe(true);
  const order = {
    campusId: "cmp-1",
    learnerId: "lrn-1",
    lines: [{ variantId: "sv-1", quantity: 1 }],
    payment: "online",
    providerReference: "reference",
  };
  expect(ShopOrderInputSchema.safeParse(order).success).toBe(true);
  expect(ShopOrderInputSchema.safeParse({ ...order, providerReference: null }).success).toBe(false);
  expect(ShopOrderStatusInputSchema.safeParse({ status: "paid" }).success).toBe(false);
  const sale = {
    campusId: "cmp-1",
    kind: "sale",
    returnsSaleId: null,
    lines: [{ variantId: "sv-1", quantity: 1, unitPrice: 100 }],
    total: 100,
    currency: "GBP",
    payment: "cash",
    walletId: null,
    at: "2026-12-18T05:00:00Z",
    clientId: "a4b5c6d7-e8f9-4a14-9526-91a2b3c4d5e6",
    deviceId: "dev-1",
  };
  expect(ShopSaleInputSchema.safeParse(sale).success).toBe(true);
  expect(ShopSaleInputSchema.safeParse({ ...sale, deviceId: null }).success).toBe(false);
  expect(ShopSaleInputSchema.safeParse({ ...sale, total: 1 }).success).toBe(false);
  expect(RestockDecisionInputSchema.safeParse({ decision: "edited" }).success).toBe(false);
  expect(
    RestockDecisionInputSchema.safeParse({
      decision: "edited",
      lines: [{ variantId: "sv-1", suggestedQuantity: 1 }],
    }).success,
  ).toBe(true);
});

type Schema = { parse: (v: unknown) => unknown; safeParse: (v: unknown) => { success: boolean } };

const blazer: ShopProduct = {
  id: "sp-1",
  tenantId: "ten-ax",
  campusId: null,
  name: "School blazer",
  category: "uniform",
  gradeLevels: ["Grade 6", "Grade 7", "Grade 8"],
  active: true,
  createdAt: "2026-05-01T04:00:00Z",
  updatedAt: "2026-05-01T04:00:00Z",
};

const small: ShopVariant = {
  id: "sv-1",
  tenantId: "ten-ax",
  productId: "sp-1",
  label: "Age 11 / navy",
  sku: "BLZ-11-NVY",
  price: 180_000,
  currency: "INR",
  stockItemId: "si-1",
  stockStoreId: "store-1",
  active: true,
};
const large: ShopVariant = {
  ...small,
  id: "sv-2",
  label: "Age 13 / navy",
  sku: "BLZ-13-NVY",
  stockItemId: "si-2",
};
const kit: ShopVariant = {
  ...small,
  id: "sv-3",
  productId: "sp-2",
  label: "Robotics kit",
  sku: "KIT-ROBO",
  stockItemId: null,
  stockStoreId: null,
};

const walletOrder: ShopOrder = {
  id: "so-1",
  tenantId: "ten-ax",
  campusId: "cmp-1",
  learnerId: "lrn-1",
  placedByPersonId: "gdn-1",
  lines: [{ variantId: "sv-1", quantity: 2, unitPrice: 180_000 }],
  total: 360_000,
  currency: "INR",
  status: "collected",
  payment: "wallet",
  walletEntryId: "we-9",
  providerReference: null,
  collectedAt: "2026-12-18T09:00:00Z",
  createdAt: "2026-12-15T15:00:00Z",
  updatedAt: "2026-12-18T09:00:00Z",
};

const onlineOrder: ShopOrder = {
  ...walletOrder,
  id: "so-2",
  status: "paid",
  payment: "online",
  walletEntryId: null,
  providerReference: "PG-778812",
  collectedAt: null,
  updatedAt: "2026-12-15T15:05:00Z",
};

const cashSale: ShopSale = {
  id: "ss-1",
  tenantId: "ten-ax",
  campusId: "cmp-1",
  kind: "sale",
  returnsSaleId: null,
  lines: [
    { variantId: "sv-2", quantity: 1, unitPrice: 180_000 },
    { variantId: "sv-3", quantity: 1, unitPrice: 180_000 },
  ],
  total: 360_000,
  currency: "INR",
  payment: "cash",
  walletEntryId: null,
  at: "2026-12-18T05:00:00Z",
  clientId: "a4b5c6d7-e8f9-4a14-9526-91a2b3c4d5e6",
  deviceId: "dev-shop-1",
  recordedByStaffProfileId: "sp-shop",
};

const cashReturn: ShopSale = {
  ...cashSale,
  id: "ss-2",
  kind: "return",
  returnsSaleId: "ss-1",
  lines: [{ variantId: "sv-2", quantity: -1, unitPrice: 180_000 }],
  total: -180_000,
  at: "2026-12-19T05:00:00Z",
  clientId: "b5c6d7e8-f90a-4b25-a637-a2b3c4d5e6f7",
};

const suggestion: RestockSuggestion = {
  id: "rs-1",
  tenantId: "ten-ax",
  campusId: "cmp-1",
  aiGenerated: true,
  lines: [{ variantId: "sv-1", suggestedQuantity: 40 }],
  reasons: ["Age 11 blazers sold 38 in the last term start week; 6 left"],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt: "2026-12-17T10:00:00Z",
};

describe("shop contracts accept the M55 records", () => {
  it.each<[string, Schema, unknown]>([
    ["a K12 blazer", ShopProductSchema, blazer],
    ["its first variant", ShopVariantSchema, small],
    ["its second variant", ShopVariantSchema, large],
    ["a made-to-order kit", ShopVariantSchema, kit],
    ["a collected wallet order", ShopOrderSchema, walletOrder],
    ["a paid online order", ShopOrderSchema, onlineOrder],
    [
      "a placed order without payment yet",
      ShopOrderSchema,
      { ...onlineOrder, status: "placed", providerReference: null },
    ],
    ["a cash till sale", ShopSaleSchema, cashSale],
    ["its return", ShopSaleSchema, cashReturn],
    ["a pending suggestion", RestockSuggestionSchema, suggestion],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("shop contracts reject unsafe records", () => {
  it.each<[string, Schema, Record<string, unknown>]>([
    ["extra keys", ShopProductSchema, { ...blazer, supplier: "X" }],
    [
      "duplicate grade levels",
      ShopProductSchema,
      { ...blazer, gradeLevels: ["Grade 6", "Grade 6"] },
    ],
    ["a lowercase SKU", ShopVariantSchema, { ...small, sku: "blz-11" }],
    ["a wrong order total", ShopOrderSchema, { ...walletOrder, total: 180_000 }],
    ["a paid wallet order without entry", ShopOrderSchema, { ...walletOrder, walletEntryId: null }],
    [
      "an online order with a wallet entry",
      ShopOrderSchema,
      { ...onlineOrder, walletEntryId: "we-1" },
    ],
    [
      "a paid online order without reference",
      ShopOrderSchema,
      { ...onlineOrder, providerReference: null },
    ],
    ["collected without collectedAt", ShopOrderSchema, { ...walletOrder, collectedAt: null }],
    ["a return without returnsSaleId", ShopSaleSchema, { ...cashReturn, returnsSaleId: null }],
    [
      "a sale line with negative quantity",
      ShopSaleSchema,
      { ...cashReturn, kind: "sale", returnsSaleId: null },
    ],
    [
      "a return with positive quantity",
      ShopSaleSchema,
      { ...cashSale, kind: "return", returnsSaleId: "ss-0" },
    ],
    ["a wrong sale total", ShopSaleSchema, { ...cashSale, total: 1 }],
    ["a wallet sale without entry", ShopSaleSchema, { ...cashSale, payment: "wallet" }],
    [
      "6 reasons",
      RestockSuggestionSchema,
      { ...suggestion, reasons: ["a", "b", "c", "d", "e", "f"] },
    ],
    ["aiGenerated false", RestockSuggestionSchema, { ...suggestion, aiGenerated: false }],
    [
      "a decided suggestion without decider",
      RestockSuggestionSchema,
      { ...suggestion, decision: "accepted", decidedAt: "2026-12-17T11:00:00Z" },
    ],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

it("requires the nullable store in variant responses and permits it on input", () => {
  const { id, tenantId, productId, stockStoreId, ...body } = small;
  expect(ShopVariantInputSchema.parse(body)).toEqual(body);
  expect(ShopVariantInputSchema.parse({ ...body, stockStoreId })).toEqual({
    ...body,
    stockStoreId,
  });
  expect(ShopVariantInputSchema.safeParse({ ...body, stockStoreId: null }).success).toBe(true);
  expect(ShopVariantSchema.safeParse({ id, tenantId, productId, ...body }).success).toBe(false);
  expect(ShopVariantInputSchema.safeParse({ ...body, stockStoreId: 123 }).success).toBe(false);
  expect(ShopVariantPatchSchema.parse({ stockStoreId })).toEqual({ stockStoreId });
  expect(ShopVariantPatchSchema.parse({ stockStoreId: null })).toEqual({ stockStoreId: null });
  expect(ShopVariantPatchSchema.safeParse({}).success).toBe(false);
  expect(ShopVariantPatchSchema.safeParse({ stockItemId: "si-1" }).success).toBe(false);
});
