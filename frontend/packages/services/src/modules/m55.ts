import {
  PAGE_SIZE_MAX,
  RestockSuggestionSchema,
  ShopOrderSchema,
  ShopProductSchema,
  ShopSaleSchema,
  ShopVariantSchema,
  pageSchema,
  type RestockDecision,
  type ShopCategory,
  type ShopOrderStatus,
  type ShopSale,
} from "@nexus/contracts";
import { keepWhilePaging, type PageAsked } from "../pages";
import { z } from "zod";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const ShopProductPage = pageSchema(ShopProductSchema);
const ShopVariantPage = pageSchema(ShopVariantSchema);
const ShopSalePage = pageSchema(ShopSaleSchema);
const RestockSuggestionPage = pageSchema(RestockSuggestionSchema);

// Read responses can mask the provider reference even when a paid order has one.
const ShopOrderResponseSchema = z.strictObject(ShopOrderSchema.shape).superRefine((order, ctx) => {
  const result = ShopOrderSchema.safeParse(order);
  if (result.success) return;
  for (const issue of result.error.issues) {
    if (issue.path[0] === "providerReference" && order.providerReference === null) continue;
    ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
  }
});
const ShopOrderPage = pageSchema(ShopOrderResponseSchema);

export interface ShopProductFilters {
  readonly category?: ShopCategory;
  readonly campusId?: string;
  readonly active?: boolean;
}

export interface ShopOrderFilters {
  readonly status?: ShopOrderStatus;
  readonly learnerId?: string;
}

export interface ShopSaleFilters {
  readonly kind?: ShopSale["kind"];
  readonly campusId?: string;
}

export interface RestockSuggestionFilters {
  readonly decision?: RestockDecision;
  readonly campusId?: string;
}

export function useShopProducts(filters: ShopProductFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m55.products(s, filters),
    (c, signal) => c.get("/shop-products", ShopProductPage, { ...all, ...filters }, { signal }),
  );
}

export function useShopVariants(productId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m55.variants(s, productId),
    (c, signal) =>
      c.get(
        `/shop-products/${encodeURIComponent(productId ?? "")}/variants`,
        ShopVariantPage,
        all,
        { signal },
      ),
    Boolean(productId),
  );
}

export function useShopOrders(filters: ShopOrderFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m55.orders(s, filters),
    (c, signal) => c.get("/shop-orders", ShopOrderPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useShopOrder(id: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m55.order(s, id),
    (c, signal) =>
      c.get(`/shop-orders/${encodeURIComponent(id ?? "")}`, ShopOrderResponseSchema, undefined, {
        signal,
      }),
    Boolean(id),
  );
}

export function useShopSales(filters: ShopSaleFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m55.sales(s, filters),
    (c, signal) => c.get("/shop-sales", ShopSalePage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useRestockSuggestions(filters: RestockSuggestionFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m55.restockSuggestions(s, filters),
    (c, signal) =>
      c.get("/restock-suggestions", RestockSuggestionPage, { ...all, ...filters }, { signal }),
  );
}
