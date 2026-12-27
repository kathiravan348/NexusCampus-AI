import {
  DailyMenuSchema,
  DemandForecastSchema,
  MealPlanSchema,
  MenuItemSchema,
  PAGE_SIZE_MAX,
  PosSaleRefundSchema,
  PosSaleSchema,
  PreOrderSchema,
  pageSchema,
  type ForecastDecision,
  type MealPlan,
  type MealService,
  type MenuCategory,
  type PosPayment,
  type PreOrderStatus,
} from "@nexus/contracts";
import { keepWhilePaging, type PageAsked } from "../pages";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const MenuItemPage = pageSchema(MenuItemSchema);
const DailyMenuPage = pageSchema(DailyMenuSchema);
const MealPlanPage = pageSchema(MealPlanSchema);
const PreOrderPage = pageSchema(PreOrderSchema);
const PosSalePage = pageSchema(PosSaleSchema);
const PosSaleRefundPage = pageSchema(PosSaleRefundSchema);
const DemandForecastPage = pageSchema(DemandForecastSchema);

export interface MenuItemFilters {
  readonly category?: MenuCategory;
  readonly active?: boolean;
}

export interface DailyMenuFilters {
  readonly service?: MealService;
  readonly from?: string;
}

export interface MealPlanFilters {
  readonly status?: MealPlan["status"];
}

export interface PreOrderFilters {
  readonly status?: PreOrderStatus;
  readonly dailyMenuId?: string;
}

export interface PosSaleFilters {
  readonly payment?: PosPayment;
}

export interface DemandForecastFilters {
  readonly decision?: ForecastDecision;
  readonly dailyMenuId?: string;
}

export function useMenuItems(filters: MenuItemFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m54.menuItems(s, filters),
    (c, signal) => c.get("/menu-items", MenuItemPage, { ...all, ...filters }, { signal }),
  );
}

export function useDailyMenus(filters: DailyMenuFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m54.dailyMenus(s, filters),
    (c, signal) => c.get("/daily-menus", DailyMenuPage, { ...all, ...filters }, { signal }),
  );
}

export function useDailyMenu(id: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m54.dailyMenu(s, id),
    (c, signal) =>
      c.get(`/daily-menus/${encodeURIComponent(id ?? "")}`, DailyMenuSchema, undefined, { signal }),
    Boolean(id),
  );
}

export function useMealPlans(filters: MealPlanFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m54.mealPlans(s, filters),
    (c, signal) => c.get("/meal-plans", MealPlanPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function usePreOrders(filters: PreOrderFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m54.preOrders(s, filters),
    (c, signal) => c.get("/pre-orders", PreOrderPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function usePosSales(filters: PosSaleFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m54.posSales(s, filters),
    (c, signal) => c.get("/pos-sales", PosSalePage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function usePosSaleRefunds() {
  return useScopedQuery(
    (s) => queryKeys.m54.posSaleRefunds(s),
    (c, signal) => c.get("/pos-sale-refunds", PosSaleRefundPage, all, { signal }),
  );
}

export function useDemandForecasts(filters: DemandForecastFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m54.demandForecasts(s, filters),
    (c, signal) =>
      c.get("/demand-forecasts", DemandForecastPage, { ...all, ...filters }, { signal }),
  );
}
