import {
  DailyMenuSchema,
  DemandForecastSchema,
  ForecastDecisionSchema,
  MealPlanSchema,
  MenuCategorySchema,
  MenuItemSchema,
  PosSaleSchema,
  PreOrderSchema,
  PreOrderStatusSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { DAILY_MENUS, MEAL_PLANS, MENU_ITEMS } from "./canteen";
import { DEMAND_FORECASTS, POS_SALES, PRE_ORDERS } from "./canteen-2";
import { GUARDIAN_RELATIONSHIPS } from "./families";
import { ALLERGIES } from "./health";
import { PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import * as IDS from "./ids-stage6-canteen";
import { ROLE_PROFILES } from "./role-profiles";
import { CAMPUSES, INSTITUTIONS } from "./tenants";
import { learnerProfileOf } from "./visitors-gate";
import { WALLET_ENTRIES, WALLETS } from "./wallet";

const fixtureSets = [
  [MenuItemSchema, MENU_ITEMS, IDS.MENU_ITEM, /^mi-/],
  [DailyMenuSchema, DAILY_MENUS, IDS.DAILY_MENU, /^dm-/],
  [MealPlanSchema, MEAL_PLANS, IDS.MEAL_PLAN, /^mp-/],
  [PreOrderSchema, PRE_ORDERS, IDS.PRE_ORDER, /^po-/],
  [PosSaleSchema, POS_SALES, IDS.POS_SALE, /^(ps|pos)-/],
  [DemandForecastSchema, DEMAND_FORECASTS, IDS.DEMAND_FORECAST, /^df-/],
] as const;

const profiles = new Map(ROLE_PROFILES.map((row) => [row.id, row]));
const learnerProfiles = new Map<string, string>(
  (Object.keys(LEARNER) as (keyof typeof LEARNER)[]).map((key) => [
    LEARNER[key],
    learnerProfileOf(PERSON[key]),
  ]),
);
const learnerIdsByProfile = new Map(
  [...learnerProfiles].map(([learnerId, profileId]) => [profileId, learnerId]),
);
const campuses = new Map<string, string>(CAMPUSES.map((row) => [row.id, row.tenantId]));
const currencies = new Map<string, string>(
  INSTITUTIONS.map((row) => [row.tenantId, row.locale.currency]),
);
const items = new Map(MENU_ITEMS.map((row) => [row.id, row]));
const menus = new Map(DAILY_MENUS.map((row) => [row.id, row]));
const wallets = new Map(WALLETS.map((row) => [row.id, row]));

function matchesAllergy(tenantId: string, learnerId: string, itemIds: readonly string[]): boolean {
  const tags = itemIds.flatMap((id) => items.get(id)?.allergenTags ?? []);
  return ALLERGIES.some(
    (row) =>
      row.tenantId === tenantId &&
      row.learnerId === learnerId &&
      row.allergenTags.some((tag) => tags.includes(tag)),
  );
}

describe("Stage 6 M54 fixtures (NEX-541)", () => {
  it("parses every row and uses each stable fixture ID once", () => {
    const allIds: string[] = [];
    for (const [schema, rows, ids, prefix] of fixtureSets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        expect(row.id).toMatch(prefix);
        expect(currencies.has(row.tenantId), row.id).toBe(true);
        allIds.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual(Object.values(ids).sort());
    }
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("gives every tenant a varied catalog, future menus and a learner meal plan", () => {
    const snapshotDate = "2026-12-17";
    for (const tenantId of Object.values(TENANT)) {
      const ownItems = MENU_ITEMS.filter((row) => row.tenantId === tenantId);
      expect(ownItems.length, tenantId).toBeGreaterThanOrEqual(4);
      expect(
        ownItems.filter((row) => !row.active),
        tenantId,
      ).toHaveLength(1);
      const futureMenus = DAILY_MENUS.filter(
        (row) => row.tenantId === tenantId && row.date > snapshotDate,
      );
      expect(
        futureMenus.some((row) => row.service === "lunch"),
        tenantId,
      ).toBe(true);
      expect(
        futureMenus.some((row) => row.service !== "lunch"),
        tenantId,
      ).toBe(true);
      expect(
        MEAL_PLANS.some((row) => row.tenantId === tenantId),
        tenantId,
      ).toBe(true);
    }

    expect(new Set(MENU_ITEMS.map((row) => row.category))).toEqual(
      new Set(MenuCategorySchema.options),
    );
    expect(MENU_ITEMS.flatMap((row) => row.allergenTags)).toEqual(
      expect.arrayContaining(["milk", "gluten", "peanuts"]),
    );
    expect(new Set(MEAL_PLANS.map((row) => row.status))).toEqual(
      new Set(["active", "paused", "ended"]),
    );
    for (const menu of DAILY_MENUS) {
      expect(campuses.get(menu.campusId), menu.id).toBe(menu.tenantId);
      for (const itemId of menu.itemIds) {
        expect(items.get(itemId), menu.id).toMatchObject({ tenantId: menu.tenantId, active: true });
      }
    }
    for (const plan of MEAL_PLANS) {
      expect(profiles.get(learnerProfiles.get(plan.learnerId) ?? ""), plan.id).toMatchObject({
        tenantId: plan.tenantId,
        kind: "learner",
      });
    }
    for (const row of [...MENU_ITEMS, ...MEAL_PLANS, ...POS_SALES]) {
      expect(row.currency, row.id).toBe(currencies.get(row.tenantId));
    }
  });

  it("links pre-orders to same-tenant learners, authorized placers and menu items", () => {
    expect(PRE_ORDERS.map((row) => row.status).sort()).toEqual(
      [...PreOrderStatusSchema.options].sort(),
    );
    for (const order of PRE_ORDERS) {
      const learner = profiles.get(learnerProfiles.get(order.learnerId) ?? "");
      expect(learner, order.id).toMatchObject({ tenantId: order.tenantId, kind: "learner" });
      const placers = GUARDIAN_RELATIONSHIPS.filter(
        (link) => link.tenantId === order.tenantId && link.learnerPersonId === learner?.personId,
      ).map((link) => link.guardianPersonId);
      expect([learner?.personId, ...placers], order.id).toContain(order.placedByPersonId);
      const menu = menus.get(order.dailyMenuId);
      expect(menu, order.id).toMatchObject({ tenantId: order.tenantId });
      for (const id of order.itemIds) {
        expect(menu?.itemIds, order.id).toContain(id);
      }
      expect(matchesAllergy(order.tenantId, order.learnerId, order.itemIds), order.id).toBe(
        order.status === "refused_allergy",
      );
    }
  });

  it("matches all five M54 wallet purchases to their sales and payers", () => {
    const sales = POS_SALES.filter((row) => row.payment === "wallet");
    const entries = WALLET_ENTRIES.filter(
      (row) => row.kind === "purchase" && row.sourceModule === "M54",
    );
    expect(sales).toHaveLength(5);
    expect(sales.map((row) => row.id).sort()).toEqual(entries.map((row) => row.sourceRefId).sort());
    for (const entry of entries) {
      const sale = sales.find((row) => row.id === entry.sourceRefId);
      const wallet = wallets.get(entry.walletId);
      expect(wallet, entry.id).toMatchObject({
        tenantId: entry.tenantId,
        currency: entry.currency,
      });
      expect(sale, entry.id).toMatchObject({
        tenantId: entry.tenantId,
        buyerKind: wallet?.holderKind,
        buyerRefId: wallet?.holderRefId,
        total: -entry.amount,
        currency: entry.currency,
        at: entry.at,
        recordedByStaffProfileId: entry.recordedByStaffProfileId,
        walletEntryId: entry.id,
      });
      if (entry.clientId !== null) expect(sale?.clientId, entry.id).toBe(entry.clientId);
      if (entry.deviceId !== null) expect(sale?.deviceId, entry.id).toBe(entry.deviceId);
    }
  });

  it("links sales to their campus, buyers, items and staff and covers all payment cases", () => {
    const guestSales = POS_SALES.filter((row) => row.payment === "cash");
    expect(guestSales).toMatchObject([{ buyerKind: "guest", buyerRefId: null }]);
    const planSales = POS_SALES.filter((row) => row.payment === "meal_plan");
    expect(planSales).toHaveLength(1);
    for (const sale of planSales) {
      const date = sale.at.slice(0, 10);
      expect(
        MEAL_PLANS.some(
          (plan) =>
            plan.tenantId === sale.tenantId &&
            learnerProfiles.get(plan.learnerId) === sale.buyerRefId &&
            plan.status === "active" &&
            plan.startsOn <= date &&
            plan.endsOn >= date,
        ),
        sale.id,
      ).toBe(true);
    }
    expect(new Set(POS_SALES.map((row) => row.clientId)).size).toBe(POS_SALES.length);
    expect(POS_SALES.filter((row) => row.allergyOverride !== null)).toHaveLength(1);
    for (const sale of POS_SALES) {
      expect(sale.deviceId, sale.id).toMatch(/^dev-pos-/);
      expect(campuses.get(sale.campusId), sale.id).toBe(sale.tenantId);
      if (sale.buyerRefId !== null) {
        expect(profiles.get(sale.buyerRefId), sale.id).toMatchObject({
          tenantId: sale.tenantId,
          kind: sale.buyerKind,
        });
      }
      expect(profiles.get(sale.recordedByStaffProfileId), sale.id).toMatchObject({
        tenantId: sale.tenantId,
        kind: "staff",
      });
      for (const line of sale.lines) {
        expect(items.get(line.itemId), sale.id).toMatchObject({
          tenantId: sale.tenantId,
          currency: sale.currency,
          price: line.unitPrice,
        });
      }
      if (sale.buyerKind === "learner" && sale.buyerRefId !== null) {
        expect(
          matchesAllergy(
            sale.tenantId,
            learnerIdsByProfile.get(sale.buyerRefId) ?? "",
            sale.lines.map((line) => line.itemId),
          ),
          sale.id,
        ).toBe(sale.allergyOverride !== null);
      }
      if (sale.allergyOverride !== null) {
        expect(profiles.get(sale.allergyOverride.byStaffProfileId), sale.id).toMatchObject({
          tenantId: sale.tenantId,
          kind: "staff",
        });
        expect(sale.allergyOverride.reason).toBe("Parent confirmed by phone");
      }
    }
  });

  it("covers every forecast decision with same-tenant menus, items and staff", () => {
    expect(DEMAND_FORECASTS.map((row) => row.decision).sort()).toEqual(
      [...ForecastDecisionSchema.options].sort(),
    );
    for (const forecast of DEMAND_FORECASTS) {
      const menu = menus.get(forecast.dailyMenuId);
      expect(menu, forecast.id).toMatchObject({ tenantId: forecast.tenantId });
      for (const line of forecast.lines) {
        expect(menu?.itemIds, forecast.id).toContain(line.itemId);
      }
      for (const reason of forecast.reasons) {
        expect(reason, forecast.id).toMatch(/\b(?:attendance totals|menus)\b/i);
        expect(reason, forecast.id).not.toMatch(/\b(?:per|lrn|staff)-[\w-]+\b/i);
      }
      if (forecast.decidedByStaffProfileId !== null) {
        expect(profiles.get(forecast.decidedByStaffProfileId), forecast.id).toMatchObject({
          tenantId: forecast.tenantId,
          kind: "staff",
        });
        expect(Date.parse(forecast.decidedAt ?? ""), forecast.id).toBeGreaterThan(
          Date.parse(forecast.createdAt),
        );
      }
    }
  });

  it("contains no long digit strings, phone numbers, email addresses or copied health notes", () => {
    const text = JSON.stringify(fixtureSets.map(([, rows]) => rows));
    expect(text).not.toMatch(/\d{8,}/);
    expect(text).not.toMatch(/\+\d[\d ()-]{5,}\d|"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/);
    expect(text).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
    for (const allergy of ALLERGIES) {
      if (allergy.reaction !== null) expect(text).not.toContain(allergy.reaction);
      if (allergy.emergencyPlanFileId !== null)
        expect(text).not.toContain(allergy.emergencyPlanFileId);
    }
  });
});
