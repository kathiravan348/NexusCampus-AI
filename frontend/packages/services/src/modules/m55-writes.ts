import {
  RestockSuggestionSchema,
  ShopOrderSchema,
  ShopProductSchema,
  ShopSaleSchema,
  ShopVariantSchema,
  type RestockDecisionInput,
  type ShopOrderInput,
  type ShopOrderStatusInput,
  type ShopProductInput,
  type ShopProductPatch,
  type ShopSale,
  type ShopSaleInput,
  type ShopVariant,
  type ShopVariantInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { z } from "zod";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useServices } from "../query";

const orderResponse = z.strictObject(ShopOrderSchema.shape).superRefine((order, ctx) => {
  const result = ShopOrderSchema.safeParse(order);
  if (result.success) return;
  for (const issue of result.error.issues) {
    if (issue.path[0] === "providerReference" && order.providerReference === null) continue;
    ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
  }
});
const products = (s: KeyScope) => queryKeys.m55.products(s, null).slice(0, -1);
const variants = (s: KeyScope) => queryKeys.m55.variants(s, null).slice(0, -1);
const orders = (s: KeyScope) => queryKeys.m55.orders(s, null).slice(0, -2);
const sales = (s: KeyScope) => queryKeys.m55.sales(s, null).slice(0, -1);
const restock = (s: KeyScope) => queryKeys.m55.restockSuggestions(s, null).slice(0, -1);
const wallets = (s: KeyScope) => queryKeys.m56.wallets(s, null).slice(0, -2);
const stockLevels = (s: KeyScope) => queryKeys.m57.stockLevels(s, null).slice(0, -1);
const stockMovements = (s: KeyScope) => queryKeys.m57.stockMovements(s, null, null).slice(0, -2);
const stockItems = (s: KeyScope) => queryKeys.m57.stockItems(s);

function useOnlineWrite<T, R>(
  method: "POST" | "PATCH",
  request: (vars: T) => { path: string; body?: unknown },
  schema: Parser<R>,
  prefixes: ((scope: KeyScope) => QueryKey)[],
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false)
        throw new Error("Connect to save");
      const { path, body } = request(vars);
      const result = await client.send(method, path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all(
        prefixes.map((prefix) => qc.invalidateQueries({ queryKey: prefix(scope) })),
      );
      return result;
    },
  });
}

export function useCreateShopProduct() {
  return useOnlineWrite(
    "POST",
    (input: ShopProductInput) => ({
      path: "/shop-products",
      body: input,
    }),
    ShopProductSchema,
    [products],
  );
}
export function useUpdateShopProduct() {
  return useOnlineWrite(
    "PATCH",
    ({ productId, input }: { productId: string; input: ShopProductPatch }) => ({
      path: `/shop-products/${encodeURIComponent(productId)}`,
      body: input,
    }),
    ShopProductSchema,
    [products, variants],
  );
}
export function useCreateShopVariant() {
  return useOnlineWrite(
    "POST",
    ({ productId, input }: { productId: string; input: ShopVariantInput }) => ({
      path: `/shop-products/${encodeURIComponent(productId)}/variants`,
      body: input,
    }),
    ShopVariantSchema,
    [variants],
  );
}
export function useUpdateShopVariant() {
  return useOnlineWrite(
    "PATCH",
    ({
      variantId,
      input,
    }: {
      variantId: string;
      input: Partial<Pick<ShopVariant, "price" | "active" | "label">>;
    }) => ({
      path: `/shop-variants/${encodeURIComponent(variantId)}`,
      body: input,
    }),
    ShopVariantSchema,
    [variants],
  );
}
export function usePlaceShopOrder() {
  return useOnlineWrite(
    "POST",
    (input: ShopOrderInput) => ({
      path: "/shop-orders",
      body: input,
    }),
    orderResponse,
    [orders, wallets, stockLevels, stockMovements, stockItems],
  );
}
export function useCancelShopOrder() {
  return useOnlineWrite(
    "POST",
    ({ orderId }: { orderId: string }) => ({
      path: `/shop-orders/${encodeURIComponent(orderId)}/cancel`,
    }),
    orderResponse,
    [orders, wallets, stockLevels, stockMovements, stockItems],
  );
}
export function useSetShopOrderStatus() {
  return useOnlineWrite(
    "PATCH",
    ({ orderId, input }: { orderId: string; input: ShopOrderStatusInput }) => ({
      path: `/shop-orders/${encodeURIComponent(orderId)}`,
      body: input,
    }),
    orderResponse,
    [orders, wallets],
  );
}
export function useDecideRestock() {
  return useOnlineWrite(
    "POST",
    ({ suggestionId, input }: { suggestionId: string; input: RestockDecisionInput }) => ({
      path: `/restock-suggestions/${encodeURIComponent(suggestionId)}/decide`,
      body: input,
    }),
    RestockSuggestionSchema,
    [restock],
  );
}
export function useRecordShopSale() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<ShopSaleInput, ShopSale>({
    moduleId: "M55",
    operation: "shop.sale",
    mergeRule: "append-only",
    send: async (client, body, key) => {
      const result = await client.send("POST", "/shop-sales", body, ShopSaleSchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: sales(scope) }),
          qc.invalidateQueries({ queryKey: stockLevels(scope) }),
          qc.invalidateQueries({ queryKey: stockMovements(scope) }),
          qc.invalidateQueries({ queryKey: stockItems(scope) }),
          ...(body.payment === "wallet"
            ? [qc.invalidateQueries({ queryKey: wallets(scope) })]
            : []),
        ]);
      }
      return result;
    },
  });
}
