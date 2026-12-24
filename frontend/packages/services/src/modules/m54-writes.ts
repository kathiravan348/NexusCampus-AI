import {
  MenuItemSchema,
  DailyMenuSchema,
  MealPlanSchema,
  PreOrderSchema,
  DemandForecastSchema,
  PosSaleRefundSchema,
  PosSaleSchema,
  type MenuItemInput,
  type DailyMenuInput,
  type MealPlanInput,
  type MealPlanStatusInput,
  type PreOrderInput,
  type ForecastDecisionInput,
  type PosSaleInput,
  type MenuItem,
  type PosSale,
  type PosSaleRefundInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { HEADER, type Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useServices } from "../query";

const items = (s: KeyScope) => queryKeys.m54.menuItems(s, null).slice(0, -1);
const menus = (s: KeyScope) => queryKeys.m54.dailyMenus(s, null).slice(0, -2);
const plans = (s: KeyScope) => queryKeys.m54.mealPlans(s, null).slice(0, -1);
const wallets = (s: KeyScope) => queryKeys.m56.wallets(s, null).slice(0, -2);
const orders = (s: KeyScope) => queryKeys.m54.preOrders(s, null).slice(0, -1);
const forecasts = (s: KeyScope) => queryKeys.m54.demandForecasts(s, null).slice(0, -1);

function useOnlineWrite<T, R>(
  method: "POST" | "PATCH",
  request: (vars: T) => { path: string; body?: unknown },
  schema: Parser<R>,
  prefix: (scope: KeyScope) => QueryKey,
  also?: (scope: KeyScope, result: R) => QueryKey | null,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const { path, body } = request(vars);
      const result = await client.send(method, path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await qc.invalidateQueries({ queryKey: prefix(scope) });
      const queryKey = also?.(scope, result);
      if (queryKey) await qc.invalidateQueries({ queryKey });
      return result;
    },
  });
}

export function useAddMenuItem() {
  return useOnlineWrite(
    "POST",
    (body: MenuItemInput) => ({ path: "/menu-items", body }),
    MenuItemSchema,
    items,
  );
}
export function useUpdateMenuItem() {
  return useOnlineWrite(
    "PATCH",
    ({ itemId, input }: { itemId: string; input: MenuItemInput }) => ({
      path: `/menu-items/${encodeURIComponent(itemId)}`,
      body: input,
    }),
    MenuItemSchema,
    items,
  );
}
export function useAddDailyMenu() {
  return useOnlineWrite(
    "POST",
    (body: DailyMenuInput) => ({ path: "/daily-menus", body }),
    DailyMenuSchema,
    menus,
  );
}
export function usePublishDailyMenu() {
  return useOnlineWrite(
    "POST",
    ({ dailyMenuId }: { dailyMenuId: string }) => ({
      path: `/daily-menus/${encodeURIComponent(dailyMenuId)}/publish`,
    }),
    DailyMenuSchema,
    menus,
  );
}
export function useAddMealPlan() {
  return useOnlineWrite(
    "POST",
    (body: MealPlanInput) => ({ path: "/meal-plans", body }),
    MealPlanSchema,
    plans,
  );
}
export function useSetMealPlanStatus() {
  return useOnlineWrite(
    "PATCH",
    ({ mealPlanId, input }: { mealPlanId: string; input: MealPlanStatusInput }) => ({
      path: `/meal-plans/${encodeURIComponent(mealPlanId)}`,
      body: input,
    }),
    MealPlanSchema,
    plans,
  );
}
export function usePlacePreOrder() {
  return useOnlineWrite(
    "POST",
    (body: PreOrderInput) => ({ path: "/pre-orders", body }),
    PreOrderSchema,
    orders,
  );
}
export function useCancelPreOrder() {
  return useOnlineWrite(
    "POST",
    ({ preOrderId }: { preOrderId: string }) => ({
      path: `/pre-orders/${encodeURIComponent(preOrderId)}/cancel`,
    }),
    PreOrderSchema,
    orders,
  );
}
export function useDecideForecast() {
  return useOnlineWrite(
    "POST",
    ({ forecastId, input }: { forecastId: string; input: ForecastDecisionInput }) => ({
      path: `/demand-forecasts/${encodeURIComponent(forecastId)}/decide`,
      body: input,
    }),
    DemandForecastSchema,
    forecasts,
  );
}

export function useRefundPosSale() {
  return useOnlineWrite(
    "POST",
    ({ saleId, input }: { saleId: string; input: PosSaleRefundInput }) => ({
      path: `/pos-sales/${encodeURIComponent(saleId)}/refunds`,
      body: input,
    }),
    PosSaleRefundSchema,
    queryKeys.m54.posSaleRefunds,
    (s, refund) => (refund.walletEntryId === null ? null : wallets(s)),
  );
}

/**
 * A till sale. A learner's allergies are checked by the server only, so a sale to a learner of an item that lists
 * allergens, or that this device does not know, is never kept for later (D315).
 */
export function useRecordPosSale() {
  const { scope } = useServices();
  const qc = useQueryClient();
  const needsCheck = (sale: PosSaleInput) => {
    if (sale.buyerKind !== "learner") return false;
    const known = new Map(
      (scope ? qc.getQueriesData<{ items: readonly MenuItem[] }>({ queryKey: items(scope) }) : [])
        .flatMap(([, page]) => page?.items ?? [])
        .map((item) => [item.id, item.allergenTags.length]),
    );
    return sale.lines.some((line) => known.get(line.itemId) !== 0);
  };
  return useOutboxMutation<PosSaleInput, PosSale>({
    moduleId: "M54",
    operation: "pos.sale",
    mergeRule: "append-only",
    priority: "high",
    onlineOnly: needsCheck,
    send: async (client, body, key) => {
      const result = await client.send("POST", "/pos-sales", body, PosSaleSchema, {
        headers: {
          ...idempotencyHeaders(key),
          ...(needsCheck(body) ? { [HEADER.onlineOnly]: "1" } : {}),
        },
      });
      if (scope) {
        await qc.invalidateQueries({ queryKey: queryKeys.m54.posSales(scope, null).slice(0, -1) });
        if (body.preOrderId) await qc.invalidateQueries({ queryKey: orders(scope) });
        if (result.payment === "wallet") await qc.invalidateQueries({ queryKey: wallets(scope) });
      }
      return result;
    },
  });
}
