import {
  ApiErrorSchema,
  DailyMenuSchema,
  DemandForecastSchema,
  MealPlanSchema,
  MenuItemSchema,
  PosSaleSchema,
  PreOrderSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER, roleId } from "../fixtures";
import { LEARNER } from "../fixtures/ids-stage3";
import {
  DAILY_MENU as D,
  DEMAND_FORECAST as F,
  MEAL_PLAN as P,
  MENU_ITEM as M,
  POS_SALE as S,
  PRE_ORDER as O,
} from "../fixtures/ids-stage6-canteen";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;
const ADMINS = [
  [ls, USER.lsPriya],
  [rv, USER.rvHelen],
  [nb, USER.nbRobert],
  [ax, USER.axKarthik],
  [hm, USER.hmWeiLing],
] as const;

const MenuItemPage = pageSchema(MenuItemSchema);
const DailyMenuPage = pageSchema(DailyMenuSchema);
const MealPlanPage = pageSchema(MealPlanSchema);
const PreOrderPage = pageSchema(PreOrderSchema);
const PosSalePage = pageSchema(PosSaleSchema);
const ForecastPage = pageSchema(DemandForecastSchema);

const lists = [
  "/menu-items",
  "/daily-menus",
  "/meal-plans",
  "/pre-orders",
  "/pos-sales",
  "/demand-forecasts",
];
const paths = [...lists, `/daily-menus/${D.rvLunch}`];

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

function enableCanteen(tenantId: string) {
  const entitlement = mockDb.entitlements.find(
    (row) => row.tenantId === tenantId && row.moduleId === "M54",
  );
  if (entitlement) entitlement.enabled = true;
  else {
    mockDb.entitlements.push({
      tenantId,
      moduleId: "M54",
      enabled: true,
      source: "plan",
      expiresAt: null,
    });
  }
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status, response.url).toBe(200);
  return schema.parse(await response.json());
}

const ERROR_MESSAGES = {
  forbidden: "You do not have permission for this.",
  invalid_request: "The request is not valid.",
  module_disabled: "This module is not part of the institution's plan.",
  not_found: "Not found.",
} as const;

async function expectError(response: Response, status: number, code: keyof typeof ERROR_MESSAGES) {
  expect(response.status, response.url).toBe(status);
  const { error } = ApiErrorSchema.parse(await response.json());
  expect(error).toEqual({
    code,
    message: ERROR_MESSAGES[code],
    ...(status === 400
      ? { details: [{ path: expect.any(String), message: "Invalid filter value" }] }
      : {}),
  });
}

const ids = (page: { items: readonly { id: string }[] }) => page.items.map((row) => row.id);
const newestFirst = (times: string[]) => [...times].sort((a, b) => Date.parse(b) - Date.parse(a));

function addRiversideRecords() {
  const plan = mockDb.mealPlans.find((row) => row.id === P.rvOliver);
  const order = mockDb.preOrders.find((row) => row.id === O.rvRefused);
  const forecast = mockDb.demandForecasts.find((row) => row.id === F.rvAccepted);
  const guardian = mockDb.users.find((row) => row.id === USER.rvGrace);
  if (!plan || !order || !forecast || !guardian) throw new Error("Expected Riverside fixtures");

  mockDb.mealPlans.push(
    { ...plan, id: "mp-test-mia", learnerId: LEARNER.rvMia, status: "paused" },
    { ...plan, id: "mp-test-leo", learnerId: order.learnerId, status: "paused" },
  );
  const familyOrder = { ...order, status: "placed" as const, placedByPersonId: guardian.personId };
  mockDb.preOrders.push(
    {
      ...familyOrder,
      id: "po-test-oliver",
      learnerId: LEARNER.rvOliver,
      dailyMenuId: D.rvLunch,
      itemIds: [M.rvJacketPotato],
      createdAt: "2026-12-17T10:00:00Z",
      updatedAt: "2026-12-17T10:00:00Z",
    },
    { ...familyOrder, id: "po-test-mia", learnerId: LEARNER.rvMia },
  );
  mockDb.demandForecasts.push({
    ...forecast,
    id: "df-test-snack",
    dailyMenuId: D.rvSnack,
    lines: [{ itemId: M.rvPeanutBar, expectedPortions: 20 }],
    decision: "pending",
    decidedByStaffProfileId: null,
    decidedAt: null,
    createdAt: "2026-12-17T11:00:00Z",
  });
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M54 read handlers", () => {
  it.each(ADMINS)("serves every endpoint to the admin of %s", async (tenantId, userId) => {
    enableCanteen(tenantId);
    const read = (path: string) => get(path, userId, tenantId);
    const tenantRows = <T extends { tenantId: string }>(rows: readonly T[]) =>
      rows.filter((row) => row.tenantId === tenantId);

    const items = await parse(await read("/menu-items"), MenuItemPage);
    const menus = await parse(await read("/daily-menus"), DailyMenuPage);
    const plans = await parse(await read("/meal-plans"), MealPlanPage);
    const orders = await parse(await read("/pre-orders"), PreOrderPage);
    const sales = await parse(await read("/pos-sales"), PosSalePage);
    const forecasts = await parse(await read("/demand-forecasts"), ForecastPage);

    expect(items.items).toEqual(tenantRows(mockDb.menuItems));
    expect(plans.items).toEqual(
      tenantRows(mockDb.mealPlans).sort((a, b) => b.startsOn.localeCompare(a.startsOn)),
    );
    expect(menus.items).toEqual(
      tenantRows(mockDb.dailyMenus).sort((a, b) => b.date.localeCompare(a.date)),
    );
    expect(orders.items).toEqual(tenantRows(mockDb.preOrders));
    expect(forecasts.items).toEqual(tenantRows(mockDb.demandForecasts));
    expect(ids(sales).sort()).toEqual(
      tenantRows(mockDb.posSales)
        .map((row) => row.id)
        .sort(),
    );
    const saleTimes = sales.items.map((row) => row.at);
    expect(saleTimes).toEqual(newestFirst(saleTimes));

    for (const menu of menus.items) {
      expect(await parse(await read(`/daily-menus/${menu.id}`), DailyMenuSchema)).toEqual(menu);
    }
  });

  it("narrows each list by each filter and sorts orders and forecasts newest first", async () => {
    addRiversideRecords();
    expect(ids(await parse(await get("/menu-items?category=drink"), MenuItemPage))).toEqual([
      M.rvCocoa,
    ]);
    expect(ids(await parse(await get("/menu-items?active=false"), MenuItemPage))).toEqual([
      M.rvCocoa,
    ]);
    expect(ids(await parse(await get("/menu-items?active=true"), MenuItemPage))).toEqual([
      M.rvJacketPotato,
      M.rvPeanutBar,
      M.rvFruitCup,
    ]);
    expect(ids(await parse(await get("/daily-menus?service=lunch"), DailyMenuPage))).toEqual([
      D.rvLunch,
    ]);
    expect(ids(await parse(await get("/daily-menus?from=2027-01-12"), DailyMenuPage))).toEqual([
      D.rvSnack,
    ]);
    expect(ids(await parse(await get("/meal-plans?status=active"), MealPlanPage))).toEqual([
      P.rvOliver,
    ]);
    expect(ids(await parse(await get("/pre-orders"), PreOrderPage))).toEqual([
      "po-test-oliver",
      O.rvRefused,
      "po-test-mia",
    ]);
    expect(ids(await parse(await get("/pre-orders?status=refused_allergy"), PreOrderPage))).toEqual(
      [O.rvRefused],
    );
    const lunchOrders = await get(`/pre-orders?dailyMenuId=${D.rvLunch}`);
    expect(ids(await parse(lunchOrders, PreOrderPage))).toEqual(["po-test-oliver"]);
    const cash = await get("/pos-sales?payment=cash", USER.nbRobert, nb);
    expect(ids(await parse(cash, PosSalePage))).toEqual([S.nbCash]);
    expect(ids(await parse(await get("/demand-forecasts"), ForecastPage))).toEqual([
      "df-test-snack",
      F.rvAccepted,
    ]);
    expect(
      ids(await parse(await get("/demand-forecasts?decision=accepted"), ForecastPage)),
    ).toEqual([F.rvAccepted]);
    const lunch = await get(`/demand-forecasts?dailyMenuId=${D.rvLunch}`);
    expect(ids(await parse(lunch, ForecastPage))).toEqual([F.rvAccepted]);
  });

  it.each([
    [USER.rvGrace, [P.rvOliver, "mp-test-mia"], ["po-test-oliver", "po-test-mia"]],
    [USER.rvOliver, [P.rvOliver], ["po-test-oliver"]],
    [USER.rvTom, [], []],
  ])(
    "limits learner records for %s and denies manager endpoints",
    async (userId, plans, orders) => {
      addRiversideRecords();
      const read = (path: string) => get(path, userId);
      expect(ids(await parse(await read("/meal-plans"), MealPlanPage))).toEqual(plans);
      expect(ids(await parse(await read("/pre-orders"), PreOrderPage))).toEqual(orders);
      expect(ids(await parse(await read("/menu-items?category=main"), MenuItemPage))).toEqual([
        M.rvJacketPotato,
      ]);
      const menus = await parse(await read("/daily-menus"), DailyMenuPage);
      expect(ids(menus)).toEqual([D.rvSnack, D.rvLunch]);
      await expectError(await read("/pos-sales"), 403, "forbidden");
      await expectError(await read("/demand-forecasts"), 403, "forbidden");
    },
  );

  it("hides another tenant's daily menu and rejects malformed filters", async () => {
    await expectError(await get(`/daily-menus/${D.lsLunch}`), 404, "not_found");
    for (const path of [
      "/menu-items?category=unknown",
      "/menu-items?active=1",
      "/daily-menus?service=brunch",
      "/daily-menus?from=2027-02-30",
      "/meal-plans?status=collected",
      "/pre-orders?status=paused",
      "/pre-orders?dailyMenuId=",
      "/pos-sales?payment=card",
      "/demand-forecasts?decision=unknown",
      "/demand-forecasts?dailyMenuId=",
    ]) {
      await expectError(await get(path), 400, "invalid_request");
    }
  });

  it("checks entitlement and permission on every endpoint", async () => {
    const teacher = mockDb.roles.find((row) => row.id === roleId(rv, "teacher"));
    if (!teacher) throw new Error("Expected the Riverside teacher role");
    teacher.permissions = teacher.permissions.filter((code) => code !== "m54.menu.read");
    for (const path of paths) await expectError(await get(path, USER.rvTom), 403, "forbidden");

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M54"),
    );
    for (const path of paths) await expectError(await get(path), 403, "module_disabled");
  });
});
