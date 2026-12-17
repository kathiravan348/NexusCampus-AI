import type { ShopOrder } from "@nexus/contracts";
import { TENANT, USER } from "@nexus/mocks";
import { useIsRestoring } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  useRestockSuggestions,
  useShopOrder,
  useShopOrders,
  useShopProducts,
  useShopSales,
  useShopVariants,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("M55 hooks", () => {
  it("loads products, variants, orders, sales and restock suggestions", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const productId = "sp-rv-workbook";
    const orderId = "so-rv-collection";
    const { result } = renderHook(
      () => ({
        products: useShopProducts({ category: "books", active: true }),
        variants: useShopVariants(productId),
        orders: useShopOrders({ status: "placed" }),
        order: useShopOrder(orderId),
        sales: useShopSales({ kind: "sale" }),
        suggestions: useRestockSuggestions({ decision: "pending" }),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const hooks = result.current;
        expect(hooks.products.data?.items.map((row) => row.id)).toEqual([productId]);
        expect(hooks.variants.data?.items.map((row) => row.id)).toEqual([
          "sv-rv-workbook-one",
          "sv-rv-workbook-two",
        ]);
        expect(hooks.orders.data?.items.map((row) => row.id)).toEqual([orderId]);
        expect(hooks.order.data?.id).toBe(orderId);
        expect(hooks.sales.data?.items.map((row) => row.id)).toEqual(["ss-rv-cash"]);
        expect(hooks.suggestions.data?.items.map((row) => row.id)).toEqual(["rsg-rv-pending"]);
      },
      { timeout: 5000 },
    );
  });

  it("loads a paid online order whose provider reference was masked", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvGrace });
    const order: ShopOrder = {
      id: "so-test-masked",
      tenantId: TENANT.riverside,
      campusId: "campus-test",
      learnerId: "learner-test",
      placedByPersonId: "person-test",
      lines: [{ variantId: "variant-test", quantity: 1, unitPrice: 1100 }],
      total: 1100,
      currency: "GBP",
      status: "paid",
      payment: "online",
      walletEntryId: null,
      providerReference: null,
      collectedAt: null,
      createdAt: "2026-12-15T08:00:00Z",
      updatedAt: "2026-12-15T09:00:00Z",
    };
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json(order));
    try {
      const { result } = renderHook(() => useShopOrder(order.id), {
        wrapper: wrapper({ db: freshDb() }),
      });

      await waitFor(() => expect(result.current.data).toEqual(order), { timeout: 5000 });
    } finally {
      fetch.mockRestore();
    }
  });

  it.each([null, ""])("keeps variants and order detail idle without an id (%s)", async (id) => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        restoring: useIsRestoring(),
        variants: useShopVariants(id),
        order: useShopOrder(id),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => expect(result.current.restoring).toBe(false), { timeout: 5000 });
    for (const query of [result.current.variants, result.current.order]) {
      expect(query.fetchStatus).toBe("idle");
      expect(query.status).toBe("pending");
    }
  });
});
