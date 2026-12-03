import {
  AffiliateConversionSchema,
  AffiliateSchema,
  CouponSchema,
  PAGE_SIZE_MAX,
  StoreOrderSchema,
  StoreProductSchema,
  StoreSubscriptionSchema,
  pageSchema,
  type CouponActiveInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const StoreProductPage = pageSchema(StoreProductSchema);
const CouponPage = pageSchema(CouponSchema);
const StoreOrderPage = pageSchema(StoreOrderSchema);
const StoreSubscriptionPage = pageSchema(StoreSubscriptionSchema);
const AffiliatePage = pageSchema(AffiliateSchema);
const AffiliateConversionPage = pageSchema(AffiliateConversionSchema);

export function useStoreProducts() {
  return useScopedQuery(
    (s) => queryKeys.m43.storeProducts(s),
    (c, signal) => c.get("/store-products", StoreProductPage, all, { signal }),
  );
}

export function useStoreProduct(productId: string) {
  return useScopedQuery(
    (s) => queryKeys.m43.storeProduct(s, productId),
    (c, signal) =>
      c.get(`/store-products/${encodeURIComponent(productId)}`, StoreProductSchema, undefined, {
        signal,
      }),
  );
}

export function useCoupons() {
  return useScopedQuery(
    (s) => queryKeys.m43.coupons(s),
    (c, signal) => c.get("/coupons", CouponPage, all, { signal }),
  );
}

export function useStoreOrders() {
  return useScopedQuery(
    (s) => queryKeys.m43.storeOrders(s),
    (c, signal) => c.get("/store-orders", StoreOrderPage, all, { signal }),
  );
}

export function useStoreOrder(orderId: string) {
  return useScopedQuery(
    (s) => queryKeys.m43.storeOrder(s, orderId),
    (c, signal) =>
      c.get(`/store-orders/${encodeURIComponent(orderId)}`, StoreOrderSchema, undefined, {
        signal,
      }),
  );
}

export function useStoreSubscriptions() {
  return useScopedQuery(
    (s) => queryKeys.m43.storeSubscriptions(s),
    (c, signal) => c.get("/store-subscriptions", StoreSubscriptionPage, all, { signal }),
  );
}

export function useAffiliates() {
  return useScopedQuery(
    (s) => queryKeys.m43.affiliates(s),
    (c, signal) => c.get("/affiliates", AffiliatePage, all, { signal }),
  );
}

export function useAffiliateConversions() {
  return useScopedQuery(
    (s) => queryKeys.m43.affiliateConversions(s),
    (c, signal) => c.get("/affiliate-conversions", AffiliateConversionPage, all, { signal }),
  );
}

/** Store staff writes (NEX-310, D110): online only, a new `Idempotency-Key` per call. */
function useM43Write<Input, Result>(
  send: (
    client: ReturnType<typeof useServices>["client"],
    input: Input,
    options: { headers: ReturnType<typeof idempotencyHeaders> },
  ) => Promise<Result>,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: Input) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const result = await send(client, input, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all([
        // Lists and details share the `store-products` / `store-orders` prefixes.
        qc.invalidateQueries({ queryKey: queryKeys.m43.storeProducts(scope).slice(0, -1) }),
        qc.invalidateQueries({ queryKey: queryKeys.m43.coupons(scope) }),
        qc.invalidateQueries({ queryKey: queryKeys.m43.storeOrders(scope).slice(0, -1) }),
      ]);
      return result;
    },
  });
}

const productPath = (productId: string) => `/store-products/${encodeURIComponent(productId)}`;

export function usePublishProduct() {
  return useM43Write((client, { productId }: { productId: string }, options) =>
    client.send(
      "POST",
      `${productPath(productId)}/publish`,
      undefined,
      StoreProductSchema,
      options,
    ),
  );
}

export function useArchiveProduct() {
  return useM43Write((client, { productId }: { productId: string }, options) =>
    client.send(
      "POST",
      `${productPath(productId)}/archive`,
      undefined,
      StoreProductSchema,
      options,
    ),
  );
}

export function useSetCouponActive() {
  return useM43Write(
    (client, { couponId, input }: { couponId: string; input: CouponActiveInput }, options) =>
      client.send(
        "POST",
        `/coupons/${encodeURIComponent(couponId)}/active`,
        input,
        CouponSchema,
        options,
      ),
  );
}

export function useRefundOrder() {
  return useM43Write((client, { orderId }: { orderId: string }, options) =>
    client.send(
      "POST",
      `/store-orders/${encodeURIComponent(orderId)}/refund`,
      undefined,
      StoreOrderSchema,
      options,
    ),
  );
}
