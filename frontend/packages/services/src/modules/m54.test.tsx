import { TENANT, USER } from "@nexus/mocks";
import { useIsRestoring } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  useDailyMenu,
  useDailyMenus,
  useDemandForecasts,
  useMealPlans,
  useMenuItems,
  usePosSales,
  usePreOrders,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("M54 hooks", () => {
  it("loads menu items, daily menus, meal plans, pre-orders, sales and forecasts", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const lunchId = "dm-rv-lunch";
    const { result } = renderHook(
      () => ({
        items: useMenuItems({ category: "drink", active: false }),
        menus: useDailyMenus({ service: "snack", from: "2027-01-12" }),
        menu: useDailyMenu(lunchId),
        plans: useMealPlans({ status: "active" }),
        orders: usePreOrders({ status: "refused_allergy", dailyMenuId: "dm-rv-snack" }),
        sales: usePosSales({ payment: "wallet" }),
        forecasts: useDemandForecasts({ decision: "accepted", dailyMenuId: lunchId }),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const hooks = result.current;
        expect(hooks.items.data?.items.map((row) => row.id)).toEqual(["mi-rv-cocoa"]);
        expect(hooks.menus.data?.items.map((row) => row.id)).toEqual(["dm-rv-snack"]);
        expect(hooks.menu.data?.id).toBe(lunchId);
        expect(hooks.plans.data?.items.map((row) => row.id)).toEqual(["mp-rv-oliver"]);
        expect(hooks.orders.data?.items.map((row) => row.id)).toEqual(["po-rv-refused"]);
        expect(hooks.sales.data?.items.map((row) => row.payment)).toEqual(["wallet"]);
        expect(hooks.forecasts.data?.items.map((row) => row.id)).toEqual(["df-rv-accepted"]);
      },
      { timeout: 5000 },
    );
  });

  it.each([null, ""])("keeps daily menu detail idle without an id (%s)", async (id) => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({ restoring: useIsRestoring(), query: useDailyMenu(id) }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => expect(result.current.restoring).toBe(false), { timeout: 5000 });
    expect(result.current.query.fetchStatus).toBe("idle");
    expect(result.current.query.status).toBe("pending");
  });
});
