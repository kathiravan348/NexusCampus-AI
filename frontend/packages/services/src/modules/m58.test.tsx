import type { PurchaseRequisitionInput } from "@nexus/contracts";
import {
  INVENTORY_STORE,
  PURCHASE_ORDER,
  PURCHASE_REQUISITION,
  QUOTE_COMPARISON,
  STOCK_ITEM,
  TENANT,
  USER,
  VENDOR,
  resetMockDb,
} from "@nexus/mocks";
import { useIsRestoring } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useCreateRequisition,
  useDecideQuoteComparison,
  useDecideRequisition,
  useDecideVendorInvoice,
  useGoodsReceipts,
  useProcurementQuoteComparisons,
  usePurchaseOrder,
  usePurchaseOrders,
  usePurchaseRequisition,
  usePurchaseRequisitions,
  usePurchaseThreeWayMatches,
  useRaisePurchaseOrder,
  useRecordGoodsReceipt,
  useRecordVendorInvoice,
  useRecordVendorQuote,
  useSetPurchaseOrderStatus,
  useSetRequisitionStatus,
  useStockLevels,
  useStockMovements,
  useVendorInvoices,
  useVendorQuotes,
  useVendors,
} from "../index";
import { ADMIN, freshDb, server, signInAs, startMockServer, wrapper } from "../test-utils";
startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});
const requisitionInput: PurchaseRequisitionInput = {
  purpose: "New paper supplies",
  currency: "GBP",
  lines: [
    { lineNo: 1, stockItemId: null, description: "Paper", quantity: 2, estimatedUnitCost: 20 },
  ],
};
const purchaseOrderId = PURCHASE_ORDER.rvAutumnPaper;
const storeId = INVENTORY_STORE.rvNorth;
const receiptInput = {
  purchaseOrderId,
  storeId,
  receivedAt: "2026-12-07T09:00:00Z",
  lines: [{ lineNo: 1, receivedQuantity: 16, acceptedQuantity: 16, rejectionNote: null }],
};
const invoiceInput = {
  purchaseOrderId,
  invoiceNumber: "INV-M58-SERVICE",
  invoiceDate: "2026-12-07",
  dueDate: "2027-01-07",
  taxAmount: 200,
  lines: [{ lineNo: 1, quantity: 40, unitPrice: 450 }],
};
it("refreshes scoped requisition lists and details with a fresh replay key per write", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvTom });
  const initialProps: { id: string | null } = { id: null };
  const { result, rerender } = renderHook(
    ({ id }: { id: string | null }) => ({
      create: useCreateRequisition(),
      status: useSetRequisitionStatus(),
      list: usePurchaseRequisitions(),
      detail: usePurchaseRequisition(id),
    }),
    { initialProps, wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(() => expect(result.current.list.data?.total).toBe(1), { timeout: 5000 });
  const keys: (string | null)[] = [];
  const track = ({ request }: { request: Request }) => {
    if (request.method === "POST") keys.push(request.headers.get("Idempotency-Key"));
  };
  server.events.on("request:start", track);
  try {
    let id = "";
    await act(async () => {
      id = (await result.current.create.mutateAsync(requisitionInput)).id;
    });
    rerender({ id });
    await waitFor(
      () => {
        expect(result.current.list.data?.total).toBe(2);
        expect(result.current.detail.data?.status).toBe("draft");
      },
      { timeout: 5000 },
    );
    await act(async () => {
      await result.current.status.mutateAsync({
        requisitionId: id,
        input: { status: "submitted" },
      });
    });
    await waitFor(
      () => {
        expect(result.current.list.data?.items.find((row) => row.id === id)?.status).toBe(
          "submitted",
        );
        expect(result.current.detail.data?.status).toBe("submitted");
      },
      { timeout: 5000 },
    );
    expect(keys).toEqual([expect.any(String), expect.any(String)]);
    expect(new Set(keys).size).toBe(2);
  } finally {
    server.events.removeListener("request:start", track);
  }
});
it("fails each procurement mutation offline without posting or queuing", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const db = freshDb();
  const { result } = renderHook(
    () => ({
      create: useCreateRequisition(),
      status: useSetRequisitionStatus(),
      decide: useDecideRequisition(),
      quote: useRecordVendorQuote(),
      comparison: useDecideQuoteComparison(),
      order: useRaisePurchaseOrder(),
      orderStatus: useSetPurchaseOrderStatus(),
      receipt: useRecordGoodsReceipt(),
      invoice: useRecordVendorInvoice(),
      invoiceDecision: useDecideVendorInvoice(),
      restoring: useIsRestoring(),
    }),
    { wrapper: wrapper({ db }) },
  );
  await waitFor(() => expect(result.current.restoring).toBe(false), { timeout: 5000 });
  const requests = vi.fn();
  server.events.on("request:start", requests);
  try {
    await act(async () => {
      const hooks = result.current;
      const requisitionId = PURCHASE_REQUISITION.rvSouthPaper;
      const attempts = [
        () => hooks.create.mutateAsync(requisitionInput),
        () => hooks.status.mutateAsync({ requisitionId, input: { status: "submitted" } }),
        () => hooks.decide.mutateAsync({ requisitionId, input: { decision: "approved" } }),
        () =>
          hooks.quote.mutateAsync({
            requisitionId,
            vendorId: VENDOR.rvOffice,
            quoteRef: "Q-1",
            validUntil: "2099-12-31",
            lines: [{ lineNo: 1, unitPrice: 15, leadTimeDays: 2 }],
          }),
        () =>
          hooks.comparison.mutateAsync({
            comparisonId: QUOTE_COMPARISON.rvSouthPaper,
            input: { decision: "accepted" },
          }),
        () => hooks.order.mutateAsync({ requisitionId, vendorQuoteId: "quote-demo" }),
        () => hooks.orderStatus.mutateAsync({ purchaseOrderId, input: { status: "issued" } }),
        () => hooks.receipt.mutateAsync(receiptInput),
        () => hooks.invoice.mutateAsync(invoiceInput),
        () =>
          hooks.invoiceDecision.mutateAsync({
            invoiceId: "invoice-demo",
            input: { decision: "approved" },
          }),
      ];
      for (const attempt of attempts) await expect(attempt()).rejects.toThrow("Connect to save");
    });
    expect(requests).not.toHaveBeenCalled();
    expect(await db.outbox.toArray()).toHaveLength(0);
  } finally {
    server.events.removeListener("request:start", requests);
  }
});
it("refreshes filtered stock and order queries after a receipt and publishes the invoice match", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const { result } = renderHook(
    () => ({
      receive: useRecordGoodsReceipt(),
      invoice: useRecordVendorInvoice(),
      order: usePurchaseOrder(purchaseOrderId),
      matches: usePurchaseThreeWayMatches(purchaseOrderId),
      stock: useStockLevels(storeId),
      movements: useStockMovements(storeId, STOCK_ITEM.rvPaper),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(
    () => {
      expect(result.current.order.data?.status).toBe("partially_received");
      expect(result.current.matches.data?.total).toBe(1);
      expect(result.current.stock.data?.items[0]).toBeDefined();
      expect(result.current.movements.data?.total).toBeDefined();
    },
    { timeout: 5000 },
  );
  const before = result.current.stock.data?.items[0]?.onHand ?? 0;
  const movementCount = result.current.movements.data?.total ?? 0;
  let invoiceId = "";
  await act(async () => {
    await result.current.receive.mutateAsync(receiptInput);
    invoiceId = (await result.current.invoice.mutateAsync(invoiceInput)).id;
  });
  await waitFor(
    () => {
      expect(result.current.order.data?.status).toBe("received");
      expect(result.current.stock.data?.items[0]?.onHand).toBe(before + 16);
      expect(result.current.movements.data?.total).toBe(movementCount + 1);
      expect(result.current.matches.data?.items).toContainEqual(
        expect.objectContaining({ vendorInvoiceId: invoiceId, result: "match" }),
      );
    },
    { timeout: 5000 },
  );
});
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
