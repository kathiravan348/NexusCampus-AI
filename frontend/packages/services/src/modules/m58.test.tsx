import type { PurchaseRequisitionInput } from "@nexus/contracts";
import {
  PURCHASE_ORDER,
  PURCHASE_REQUISITION,
  QUOTE_COMPARISON,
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
  useGoodsReceipts,
  useProcurementQuoteComparisons,
  usePurchaseOrder,
  usePurchaseOrders,
  usePurchaseRequisition,
  usePurchaseRequisitions,
  usePurchaseThreeWayMatches,
  useRecordVendorQuote,
  useSetRequisitionStatus,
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

it("fails each requisition mutation offline without posting or queuing", async () => {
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
      await expect(hooks.create.mutateAsync(requisitionInput)).rejects.toThrow("Connect to save");
      await expect(
        hooks.status.mutateAsync({ requisitionId, input: { status: "submitted" } }),
      ).rejects.toThrow("Connect to save");
      await expect(
        hooks.decide.mutateAsync({ requisitionId, input: { decision: "approved" } }),
      ).rejects.toThrow("Connect to save");
      await expect(
        hooks.quote.mutateAsync({
          requisitionId,
          vendorId: VENDOR.rvOffice,
          quoteRef: "Q-1",
          validUntil: "2099-12-31",
          lines: [{ lineNo: 1, unitPrice: 15, leadTimeDays: 2 }],
        }),
      ).rejects.toThrow("Connect to save");
      await expect(
        hooks.comparison.mutateAsync({
          comparisonId: QUOTE_COMPARISON.rvSouthPaper,
          input: { decision: "accepted" },
        }),
      ).rejects.toThrow("Connect to save");
    });
    expect(requests).not.toHaveBeenCalled();
    expect(await db.outbox.toArray()).toHaveLength(0);
  } finally {
    server.events.removeListener("request:start", requests);
  }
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
