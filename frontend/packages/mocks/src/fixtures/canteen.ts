import type { DailyMenu, MealPlan, MenuItem } from "@nexus/contracts";
import { CAMPUS, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import { DAILY_MENU as D, MEAL_PLAN as P, MENU_ITEM as M } from "./ids-stage6-canteen";
import { INSTITUTIONS } from "./tenants";

const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;
const catalogAt = "2026-09-01T08:00:00Z";
const publishedAt = "2026-12-17T08:00:00Z";

function currencyOf(tenantId: string): string {
  const currency = INSTITUTIONS.find((row) => row.tenantId === tenantId)?.locale.currency;
  if (!currency) throw new Error(`Missing institution currency for ${tenantId}`);
  return currency;
}

function items(tenantId: string, rows: readonly ItemInput[]): MenuItem[] {
  return rows.map(([id, name, category, price, allergenTags, active = true]) => ({
    id,
    tenantId,
    name,
    category,
    price,
    currency: currencyOf(tenantId),
    allergenTags,
    dietTags: allergenTags.includes("eggs") ? [] : ["vegetarian"],
    active,
    createdAt: catalogAt,
    updatedAt: catalogAt,
  }));
}

type ItemInput = readonly [
  id: string,
  name: string,
  category: MenuItem["category"],
  price: number,
  allergenTags: MenuItem["allergenTags"],
  active?: boolean,
];

export const MENU_ITEMS: readonly MenuItem[] = [
  ...items(LS, [
    [M.lsEggRice, "Egg fried rice", "main", 6_000, ["eggs"]],
    [M.lsApple, "Apple slices", "side", 2_000, []],
    [M.lsMilk, "Warm milk", "drink", 2_500, ["milk"]],
    [M.lsCustard, "Vanilla custard", "dessert", 3_500, ["milk", "eggs"], false],
  ]),
  ...items(RV, [
    [M.rvJacketPotato, "Jacket potato with beans", "main", 450, []],
    [M.rvPeanutBar, "Peanut oat bar", "snack", 150, ["peanuts", "gluten"]],
    [M.rvFruitCup, "Seasonal fruit cup", "side", 125, []],
    [M.rvCocoa, "Hot cocoa", "drink", 180, ["milk"], false],
  ]),
  ...items(NB, [
    [M.nbBeanWrap, "Black bean wrap", "main", 650, ["gluten"]],
    [M.nbCarrots, "Carrot sticks", "side", 175, []],
    [M.nbLemonade, "Lemonade", "drink", 225, []],
    [M.nbCookie, "Oat cookie", "dessert", 200, ["gluten", "milk"], false],
  ]),
  ...items(AX, [
    [M.axChickpeaRice, "Chickpea rice bowl", "main", 8_500, []],
    [M.axCucumber, "Cucumber salad", "side", 2_500, []],
    [M.axPoha, "Lemon poha", "snack", 4_000, ["peanuts"]],
    [M.axLassi, "Mango lassi", "drink", 4_500, ["milk"], false],
  ]),
  ...items(HM, [
    [M.hmNoodleBowl, "Vegetable noodle bowl", "main", 750, ["gluten", "soy"]],
    [M.hmEdamame, "Steamed edamame", "side", 250, ["soy"]],
    [M.hmSoyMilk, "Soy milk", "drink", 200, ["soy"]],
    [M.hmMangoPudding, "Mango pudding", "dessert", 350, ["milk"], false],
  ]),
];

function menus(
  tenantId: string,
  campusId: string,
  rows: readonly [string, string, DailyMenu["service"], string[]][],
): DailyMenu[] {
  return rows.map(([id, date, service, itemIds]) => ({
    id,
    tenantId,
    campusId,
    date,
    service,
    itemIds,
    publishedAt,
  }));
}

export const DAILY_MENUS: readonly DailyMenu[] = [
  {
    id: D.lsPastLunch,
    tenantId: LS,
    campusId: CAMPUS.littleSteps,
    date: "2026-12-09",
    service: "lunch",
    itemIds: [M.lsEggRice, M.lsApple],
    publishedAt: "2026-12-07T08:00:00Z",
  },
  ...menus(LS, CAMPUS.littleSteps, [
    [D.lsLunch, "2027-01-11", "lunch", [M.lsEggRice, M.lsApple]],
    [D.lsSnack, "2027-01-12", "snack", [M.lsApple, M.lsMilk]],
  ]),
  ...menus(RV, CAMPUS.riversideNorth, [
    [D.rvLunch, "2027-01-11", "lunch", [M.rvJacketPotato, M.rvFruitCup]],
    [D.rvSnack, "2027-01-12", "snack", [M.rvPeanutBar, M.rvFruitCup]],
  ]),
  ...menus(NB, CAMPUS.northbridge, [
    [D.nbLunch, "2027-01-11", "lunch", [M.nbBeanWrap, M.nbCarrots]],
    [D.nbBreakfast, "2027-01-12", "breakfast", [M.nbCarrots, M.nbLemonade]],
  ]),
  ...menus(AX, CAMPUS.apex, [
    [D.axLunch, "2027-01-11", "lunch", [M.axChickpeaRice, M.axCucumber]],
    [D.axBreakfast, "2027-01-12", "breakfast", [M.axPoha]],
  ]),
  ...menus(HM, CAMPUS.harmony, [
    [D.hmLunch, "2027-01-11", "lunch", [M.hmNoodleBowl, M.hmEdamame]],
    [D.hmDinner, "2027-01-12", "dinner", [M.hmNoodleBowl, M.hmSoyMilk]],
  ]),
];

function lunchPlan(
  id: string,
  tenantId: string,
  learnerId: string,
  price: number,
  status: MealPlan["status"],
  endsOn: string,
): MealPlan {
  return {
    id,
    tenantId,
    learnerId,
    name: "Weekday lunch plan",
    services: ["lunch"],
    startsOn: "2026-12-01",
    endsOn,
    price,
    currency: currencyOf(tenantId),
    status,
  };
}

export const MEAL_PLANS: readonly MealPlan[] = [
  lunchPlan(P.lsKavya, LS, LEARNER.lsKavya, 90_000, "active", "2027-01-29"),
  lunchPlan(P.rvOliver, RV, LEARNER.rvOliver, 6_000, "active", "2027-01-29"),
  lunchPlan(P.nbJordan, NB, LEARNER.nbJordan, 8_000, "paused", "2027-01-29"),
  lunchPlan(P.axVijay, AX, LEARNER.axVijay, 110_000, "ended", "2026-12-11"),
  lunchPlan(P.hmEthan, HM, LEARNER.hmEthan, 9_000, "active", "2027-01-29"),
];
