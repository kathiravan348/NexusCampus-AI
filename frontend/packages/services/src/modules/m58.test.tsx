import { PURCHASE_ORDER, PURCHASE_REQUISITION, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useGoodsReceipts,
  useProcurementQuoteComparisons,
  usePurchaseOrder,
  usePurchaseOrders,
  usePurchaseRequisition,
  usePurchaseRequisitions,
  usePurchaseThreeWayMatches,
  useVendorInvoices,
  useVendorQuotes,
  useVendors,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M58 hooks", () => {
  it("loads all M58 procurement hooks and filters for Riverside admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        vendors: useVendors(),
        requisitions: usePurchaseRequisitions(),
        requisition: usePurchaseRequisition(PURCHASE_REQUISITION.rvAutumnPaper),
        noRequisition: usePurchaseRequisition(null),
        quotes: useVendorQuotes(),
        quotesByReq: useVendorQuotes(PURCHASE_REQUISITION.rvAutumnPaper),
        comparisons: useProcurementQuoteComparisons(),
        comparisonsByReq: useProcurementQuoteComparisons(PURCHASE_REQUISITION.rvSouthPaper),
        orders: usePurchaseOrders(),
        order: usePurchaseOrder(PURCHASE_ORDER.rvAutumnPaper),
        noOrder: usePurchaseOrder(null),
        receipts: useGoodsReceipts(),
        receiptsByOrder: useGoodsReceipts(PURCHASE_ORDER.rvAutumnPaper),
        invoices: useVendorInvoices(),
        invoicesByOrder: useVendorInvoices(PURCHASE_ORDER.rvAutumnPaper),
        matches: usePurchaseThreeWayMatches(),
        matchesByOrder: usePurchaseThreeWayMatches(PURCHASE_ORDER.rvAutumnPaper),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.vendors.data?.total).toBe(3);
        expect(r.requisitions.data?.total).toBe(2);
        expect(r.requisition.data?.id).toBe(PURCHASE_REQUISITION.rvAutumnPaper);
        expect(r.noRequisition.fetchStatus).toBe("idle");
        expect(r.quotes.data?.total).toBe(4);
        expect(r.quotesByReq.data?.items).toHaveLength(2);
        expect(r.comparisons.data?.total).toBe(2);
        expect(r.comparisonsByReq.data?.items).toHaveLength(1);
        expect(r.orders.data?.total).toBe(1);
        expect(r.order.data?.id).toBe(PURCHASE_ORDER.rvAutumnPaper);
        expect(r.noOrder.fetchStatus).toBe("idle");
        expect(r.receipts.data?.total).toBe(1);
        expect(r.receiptsByOrder.data?.items).toHaveLength(1);
        expect(r.invoices.data?.total).toBe(1);
        expect(r.invoicesByOrder.data?.items).toHaveLength(1);
        expect(r.matches.data?.total).toBe(1);
        expect(r.matchesByOrder.data?.items).toHaveLength(1);
      },
      { timeout: 5000 },
    );
  });

  it("loads vendors and own requisitions for a Riverside teacher", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvTom });
    const { result } = renderHook(
      () => ({
        vendors: useVendors(),
        requisitions: usePurchaseRequisitions(),
        ownRequisition: usePurchaseRequisition(PURCHASE_REQUISITION.rvAutumnPaper),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.vendors.data?.total).toBe(3);
        expect(r.requisitions.data?.items.map((item) => item.id)).toEqual([
          PURCHASE_REQUISITION.rvAutumnPaper,
        ]);
        expect(r.ownRequisition.data?.id).toBe(PURCHASE_REQUISITION.rvAutumnPaper);
      },
      { timeout: 5000 },
    );
  });
});
