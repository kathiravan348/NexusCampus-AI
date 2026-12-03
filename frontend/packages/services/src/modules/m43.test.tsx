import { COUPON, STORE_ORDER, STORE_PRODUCT, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useArchiveProduct,
  usePublishProduct,
  useRefundOrder,
  useSetCouponActive,
  useAffiliateConversions,
  useAffiliates,
  useCoupons,
  useStoreOrder,
  useStoreOrders,
  useStoreProduct,
  useStoreProducts,
  useStoreSubscriptions,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M43 hooks", () => {
  it("loads and parses store lists and details", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.harmony, userId: USER.hmWeiLing });
    const { result } = renderHook(
      () => ({
        products: useStoreProducts(),
        product: useStoreProduct(STORE_PRODUCT.hmCourse),
        coupons: useCoupons(),
        orders: useStoreOrders(),
        order: useStoreOrder(STORE_ORDER.hmRefunded),
        subscriptions: useStoreSubscriptions(),
        affiliates: useAffiliates(),
        conversions: useAffiliateConversions(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const { products, product, coupons, orders, order } = result.current;
      const { subscriptions, affiliates, conversions } = result.current;
      expect(products.data?.total).toBe(4);
      expect(product.data?.id).toBe(STORE_PRODUCT.hmCourse);
      expect(coupons.data?.total).toBe(1);
      expect(orders.data?.total).toBe(3);
      expect(order.data?.id).toBe(STORE_ORDER.hmRefunded);
      expect(subscriptions.data?.total).toBe(2);
      expect(affiliates.data?.total).toBe(1);
      expect(conversions.data?.total).toBe(1);
    });
  });
});

describe("M43 store write hooks (NEX-310)", () => {
  it("keys each write and refreshes products, coupons and orders", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.apex, userId: USER.axKarthik });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-01T06:00:00Z"));
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { result } = renderHook(
        () => ({
          products: useStoreProducts(),
          coupons: useCoupons(),
          orders: useStoreOrders(),
          publish: usePublishProduct(),
          archive: useArchiveProduct(),
          coupon: useSetCouponActive(),
          refund: useRefundOrder(),
        }),
        { wrapper: wrapper({ db: freshDb() }) },
      );
      await waitFor(() => {
        expect(result.current.products.isSuccess).toBe(true);
        expect(result.current.coupons.isSuccess).toBe(true);
        expect(result.current.orders.isSuccess).toBe(true);
      });
      const keys = new Set<string>();

      async function verifyWrite(path: string, mutate: () => Promise<unknown>) {
        fetchSpy.mockClear();
        await act(async () => {
          await mutate();
        });
        const requests = fetchSpy.mock.calls.map(([input, init]) =>
          input instanceof Request ? input : new Request(new URL(input, "http://localhost"), init),
        );
        const write = requests.find(
          (request) => request.method === "POST" && new URL(request.url).pathname.endsWith(path),
        );
        const key = write?.headers.get("Idempotency-Key");
        expect(key).toBeTruthy();
        if (key) keys.add(key);
        const reads = requests
          .filter((request) => request.method === "GET")
          .map((request) => new URL(request.url).pathname);
        expect(reads).toEqual(
          expect.arrayContaining([
            expect.stringMatching(/\/store-products$/),
            expect.stringMatching(/\/coupons$/),
            expect.stringMatching(/\/store-orders$/),
          ]),
        );
      }

      await verifyWrite(`/store-products/${STORE_PRODUCT.axAiDraft}/publish`, () =>
        result.current.publish.mutateAsync({ productId: STORE_PRODUCT.axAiDraft }),
      );
      await verifyWrite(`/store-products/${STORE_PRODUCT.axCourse}/archive`, () =>
        result.current.archive.mutateAsync({ productId: STORE_PRODUCT.axCourse }),
      );
      await verifyWrite(`/coupons/${COUPON.axPercent}/active`, () =>
        result.current.coupon.mutateAsync({ couponId: COUPON.axPercent, input: { active: false } }),
      );
      await verifyWrite(`/store-orders/${STORE_ORDER.axPaid}/refund`, () =>
        result.current.refund.mutateAsync({ orderId: STORE_ORDER.axPaid }),
      );
      await waitFor(() => {
        expect(result.current.coupons.data?.items[0]?.active).toBe(false);
        const paid = result.current.orders.data?.items.find((row) => row.id === STORE_ORDER.axPaid);
        expect(paid?.status).toBe("refunded");
      });
      expect(keys.size).toBe(4);

      // A refunded order cannot be refunded again: the hook surfaces the 409.
      await act(async () => {
        await expect(
          result.current.refund.mutateAsync({ orderId: STORE_ORDER.axPaid }),
        ).rejects.toThrow();
      });
    } finally {
      fetchSpy.mockRestore();
      vi.useRealTimers();
    }
  });
});
