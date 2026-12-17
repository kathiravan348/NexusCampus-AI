import {
  RestockDecisionSchema,
  RestockSuggestionSchema,
  ShopCategorySchema,
  ShopOrderSchema,
  ShopOrderStatusSchema,
  ShopProductSchema,
  ShopSaleSchema,
  ShopVariantSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { GUARDIAN_RELATIONSHIPS } from "./families";
import { PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import * as IDS from "./ids-stage6-shop";
import { STOCK_ITEMS } from "./inventory";
import { ROLE_PROFILES } from "./role-profiles";
import { SHOP_PRODUCTS, SHOP_VARIANTS } from "./shop";
import { RESTOCK_SUGGESTIONS, SHOP_ORDERS, SHOP_SALES } from "./shop-2";
import { CAMPUSES, INSTITUTIONS } from "./tenants";
import { learnerProfileOf } from "./visitors-gate";
import { WALLET_ENTRIES, WALLETS } from "./wallet";

const fixtureSets = [
  [ShopProductSchema, SHOP_PRODUCTS, IDS.SHOP_PRODUCT, /^sp-/],
  [ShopVariantSchema, SHOP_VARIANTS, IDS.SHOP_VARIANT, /^sv-/],
  [ShopOrderSchema, SHOP_ORDERS, IDS.SHOP_ORDER, /^so-/],
  [ShopSaleSchema, SHOP_SALES, IDS.SHOP_SALE, /^ss-/],
  [RestockSuggestionSchema, RESTOCK_SUGGESTIONS, IDS.RESTOCK_SUGGESTION, /^rsg-/],
] as const;

const campuses = new Map<string, string>(CAMPUSES.map((row) => [row.id, row.tenantId]));
const currencies = new Map<string, string>(
  INSTITUTIONS.map((row) => [row.tenantId, row.locale.currency]),
);
const profiles = new Map(ROLE_PROFILES.map((row) => [row.id, row]));
const learners = new Map<string, string>(
  (Object.keys(LEARNER) as (keyof typeof LEARNER)[]).map((key) => [
    LEARNER[key],
    learnerProfileOf(PERSON[key]),
  ]),
);
const products = new Map(SHOP_PRODUCTS.map((row) => [row.id, row]));
const variants = new Map(SHOP_VARIANTS.map((row) => [row.id, row]));
const stock = new Map(STOCK_ITEMS.map((row) => [row.id, row]));

function checkVariantAt(variantId: string, tenantId: string, campusId: string) {
  const variant = variants.get(variantId);
  const product = products.get(variant?.productId ?? "");
  expect(variant, variantId).toMatchObject({ tenantId, active: true });
  expect(product, variantId).toMatchObject({ tenantId, active: true });
  expect([null, campusId], variantId).toContain(product?.campusId);
}

describe("Stage 6 M55 fixtures (NEX-542)", () => {
  it("parses every row and uses each declared ID once", () => {
    const ids: string[] = [];
    for (const [schema, rows, declaredIds, prefix] of fixtureSets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        expect(row.id).toMatch(prefix);
        expect(currencies.has(row.tenantId), row.id).toBe(true);
        ids.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual(Object.values(declaredIds).sort());
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("covers all catalog cases and keeps products, SKUs and stock within their tenant", () => {
    expect(new Set(SHOP_PRODUCTS.map((row) => row.category))).toEqual(
      new Set(ShopCategorySchema.options),
    );
    for (const tenantId of Object.values(TENANT)) {
      const ownProducts = SHOP_PRODUCTS.filter((row) => row.tenantId === tenantId);
      const ownVariants = SHOP_VARIANTS.filter((row) => row.tenantId === tenantId);
      expect(ownProducts.length, tenantId).toBeGreaterThanOrEqual(3);
      expect(
        ownProducts.filter((row) => !row.active),
        tenantId,
      ).toHaveLength(1);
      expect(
        ownProducts.filter((row) => row.campusId === null),
        tenantId,
      ).toHaveLength(1);
      expect(
        ownProducts.some((row) => row.gradeLevels.length === 0),
        tenantId,
      ).toBe(true);
      expect(
        ownVariants.filter((row) => !row.active),
        tenantId,
      ).toHaveLength(1);
      expect(
        ownVariants.some((row) => row.stockItemId === null),
        tenantId,
      ).toBe(true);
      expect(
        ownVariants.some((row) => row.stockItemId !== null),
        tenantId,
      ).toBe(true);
      expect(new Set(ownVariants.map((row) => row.sku)).size, tenantId).toBe(ownVariants.length);

      for (const product of ownProducts) {
        if (product.campusId !== null) {
          expect(campuses.get(product.campusId), product.id).toBe(tenantId);
        }
        if (product.active) {
          const activeVariants = ownVariants.filter((v) => v.productId === product.id && v.active);
          expect(activeVariants.length, product.id).toBeGreaterThanOrEqual(2);
        }
      }
      for (const variant of ownVariants) {
        expect(products.get(variant.productId), variant.id).toMatchObject({ tenantId });
        expect(variant.currency, variant.id).toBe(currencies.get(tenantId));
        if (variant.stockItemId !== null) {
          expect(stock.get(variant.stockItemId), variant.id).toMatchObject({
            tenantId,
            currency: variant.currency,
          });
        }
      }
    }
  });

  it("links orders to their campus, learner, authorized placer and priced variants", () => {
    expect(new Set(SHOP_ORDERS.map((row) => row.status))).toEqual(
      new Set(ShopOrderStatusSchema.options),
    );
    expect(SHOP_ORDERS.filter((row) => row.payment === "online")).toMatchObject([
      { status: "paid", providerReference: "pay_demo_ls_0001" },
    ]);
    expect(SHOP_ORDERS.filter((row) => row.payment === "cash_on_collection")).toMatchObject([
      { status: "placed" },
    ]);
    for (const order of SHOP_ORDERS) {
      expect(campuses.get(order.campusId), order.id).toBe(order.tenantId);
      expect(order.currency, order.id).toBe(currencies.get(order.tenantId));
      const learner = profiles.get(learners.get(order.learnerId ?? "") ?? "");
      expect(learner, order.id).toMatchObject({ tenantId: order.tenantId, kind: "learner" });
      const guardians = GUARDIAN_RELATIONSHIPS.filter(
        (link) => link.tenantId === order.tenantId && link.learnerPersonId === learner?.personId,
      ).map((link) => link.guardianPersonId);
      expect([learner?.personId, ...guardians], order.id).toContain(order.placedByPersonId);
      expect(
        [...profiles.values()].some(
          (p) => p.tenantId === order.tenantId && p.personId === order.placedByPersonId,
        ),
        order.id,
      ).toBe(true);
      for (const line of order.lines) {
        checkVariantAt(line.variantId, order.tenantId, order.campusId);
        expect(variants.get(line.variantId)?.price, order.id).toBe(line.unitPrice);
      }
    }
  });

  it("reconciles all five wallet orders, including the Little Steps reversal", () => {
    const orders = SHOP_ORDERS.filter((row) => row.payment === "wallet");
    const purchases = WALLET_ENTRIES.filter(
      (entry) => entry.kind === "purchase" && entry.sourceModule === "M55",
    );
    expect(orders).toHaveLength(5);
    const sourceRefs = purchases.map((row) => row.sourceRefId).sort();
    expect(orders.map((row) => row.id).sort()).toEqual(sourceRefs);
    for (const purchase of purchases) {
      const order = orders.find((row) => row.id === purchase.sourceRefId);
      const wallet = WALLETS.find((row) => row.id === purchase.walletId);
      expect(order, purchase.id).toMatchObject({
        tenantId: purchase.tenantId,
        currency: purchase.currency,
        total: -purchase.amount,
      });
      expect(wallet, purchase.id).toMatchObject({
        tenantId: purchase.tenantId,
        currency: purchase.currency,
        holderKind: "learner",
        holderRefId: learners.get(order?.learnerId ?? ""),
      });
      if (purchase.tenantId === TENANT.littleSteps) {
        expect(order, purchase.id).toMatchObject({
          id: IDS.SHOP_ORDER.lsWallet,
          status: "cancelled",
          walletEntryId: null,
        });
        const reversal = WALLET_ENTRIES.find((entry) => entry.reversesEntryId === purchase.id);
        expect(reversal, purchase.id).toMatchObject({
          kind: "reversal",
          walletId: purchase.walletId,
          tenantId: purchase.tenantId,
          currency: purchase.currency,
          amount: -purchase.amount,
        });
        expect(order?.updatedAt).toBe(reversal?.at);
      } else {
        expect(["paid", "ready", "collected"], purchase.id).toContain(order?.status);
        expect(order?.walletEntryId, purchase.id).toBe(purchase.id);
      }
    }
  });

  it("covers cash sales at every tenant and appends a return against an earlier sale", () => {
    const soldTenants = SHOP_SALES.filter((row) => row.kind === "sale").map((row) => row.tenantId);
    expect(new Set(soldTenants)).toEqual(new Set(Object.values(TENANT)));
    expect(new Set(SHOP_SALES.map((row) => row.clientId)).size).toBe(SHOP_SALES.length);
    const returns = SHOP_SALES.filter((row) => row.kind === "return");
    expect(returns).toHaveLength(1);
    for (const sale of SHOP_SALES) {
      expect(campuses.get(sale.campusId), sale.id).toBe(sale.tenantId);
      expect(sale.currency, sale.id).toBe(currencies.get(sale.tenantId));
      expect(sale.payment, sale.id).toBe("cash");
      expect(sale.deviceId, sale.id).toMatch(/^dev-shop-/);
      expect(profiles.get(sale.recordedByStaffProfileId), sale.id).toMatchObject({
        tenantId: sale.tenantId,
        kind: "staff",
      });
      for (const line of sale.lines) {
        checkVariantAt(line.variantId, sale.tenantId, sale.campusId);
        expect(variants.get(line.variantId)?.price, sale.id).toBe(line.unitPrice);
      }
    }
    for (const refund of returns) {
      const sale = SHOP_SALES.find((row) => row.id === refund.returnsSaleId);
      expect(sale, refund.id).toMatchObject({
        tenantId: refund.tenantId,
        campusId: refund.campusId,
        kind: "sale",
        total: -refund.total,
        lines: refund.lines.map((line) => ({ ...line, quantity: -line.quantity })),
      });
      expect(Date.parse(sale?.at ?? ""), refund.id).toBeLessThan(Date.parse(refund.at));
    }
  });

  it("covers restock decisions with local variants, sales and stock reasons, and staff", () => {
    expect(RESTOCK_SUGGESTIONS.map((row) => row.decision).sort()).toEqual(
      [...RestockDecisionSchema.options].sort(),
    );
    for (const suggestion of RESTOCK_SUGGESTIONS) {
      expect(campuses.get(suggestion.campusId), suggestion.id).toBe(suggestion.tenantId);
      for (const line of suggestion.lines) {
        checkVariantAt(line.variantId, suggestion.tenantId, suggestion.campusId);
      }
      for (const reason of suggestion.reasons) {
        expect(reason, suggestion.id).toMatch(/^(?:(?:A |The )?till |(?:The previous )?stock )/i);
        expect(reason, suggestion.id).not.toMatch(/\b(?:per|lrn|staff)-[\w-]+\b/i);
      }
      if (suggestion.decidedByStaffProfileId !== null) {
        expect(profiles.get(suggestion.decidedByStaffProfileId), suggestion.id).toMatchObject({
          tenantId: suggestion.tenantId,
          kind: "staff",
        });
        expect(Date.parse(suggestion.decidedAt ?? ""), suggestion.id).toBeGreaterThan(
          Date.parse(suggestion.createdAt),
        );
      }
    }
  });

  it("contains no long digit strings, phone numbers or email addresses", () => {
    const serialized = JSON.stringify(fixtureSets.map(([, rows]) => rows));
    expect(serialized).not.toMatch(/\d{8,}/);
    expect(serialized).not.toMatch(/\+\d[\d ()-]{5,}\d/);
    expect(serialized).not.toMatch(/"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/);
    expect(serialized).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
  });
});
