import {
  GoodsReceiptSchema,
  PAGE_SIZE_MAX,
  ProcurementQuoteComparisonSchema,
  PurchaseOrderSchema,
  PurchaseRequisitionSchema,
  PurchaseThreeWayMatchSchema,
  VendorInvoiceSchema,
  VendorQuoteSchema,
  VendorSchema,
  pageSchema,
  type GoodsReceiptInput,
  type ProcurementQuoteComparisonDecisionInput,
  type PurchaseOrderInput,
  type PurchaseOrderStatusInput,
  type PurchaseRequisitionDecisionInput,
  type PurchaseRequisitionInput,
  type PurchaseRequisitionStatusInput,
  type VendorInvoiceDecisionInput,
  type VendorInvoiceInput,
  type VendorQuoteInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { z } from "zod";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const VendorPage = pageSchema(VendorSchema);
const PurchaseRequisitionPage = pageSchema(PurchaseRequisitionSchema);
const VendorQuotePage = pageSchema(VendorQuoteSchema);
const ProcurementQuoteComparisonPage = pageSchema(ProcurementQuoteComparisonSchema);
const PurchaseOrderPage = pageSchema(PurchaseOrderSchema);
const GoodsReceiptPage = pageSchema(GoodsReceiptSchema);
const VendorInvoicePage = pageSchema(VendorInvoiceSchema);
const PurchaseThreeWayMatchPage = pageSchema(PurchaseThreeWayMatchSchema);

export function useVendors() {
  return useScopedQuery(
    (s) => queryKeys.m58.vendors(s),
    (c, signal) => c.get("/vendors", VendorPage, all, { signal }),
  );
}

export function usePurchaseRequisitions() {
  return useScopedQuery(
    (s) => queryKeys.m58.purchaseRequisitions(s),
    (c, signal) => c.get("/purchase-requisitions", PurchaseRequisitionPage, all, { signal }),
  );
}

export function usePurchaseRequisition(requisitionId: string | null) {
  const path = `/purchase-requisitions/${encodeURIComponent(requisitionId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m58.purchaseRequisition(s, requisitionId),
    (c, signal) => c.get(path, PurchaseRequisitionSchema, undefined, { signal }),
    requisitionId !== null,
  );
}

export function useVendorQuotes(requisitionId: string | null = null) {
  const query = requisitionId === null ? all : { ...all, requisitionId };
  return useScopedQuery(
    (s) => queryKeys.m58.vendorQuotes(s, requisitionId),
    (c, signal) => c.get("/vendor-quotes", VendorQuotePage, query, { signal }),
  );
}

export function useProcurementQuoteComparisons(requisitionId: string | null = null) {
  const query = requisitionId === null ? all : { ...all, requisitionId };
  return useScopedQuery(
    (s) => queryKeys.m58.procurementQuoteComparisons(s, requisitionId),
    (c, signal) =>
      c.get("/procurement-quote-comparisons", ProcurementQuoteComparisonPage, query, { signal }),
  );
}

export function usePurchaseOrders() {
  return useScopedQuery(
    (s) => queryKeys.m58.purchaseOrders(s),
    (c, signal) => c.get("/purchase-orders", PurchaseOrderPage, all, { signal }),
  );
}

export function usePurchaseOrder(purchaseOrderId: string | null) {
  const path = `/purchase-orders/${encodeURIComponent(purchaseOrderId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m58.purchaseOrder(s, purchaseOrderId),
    (c, signal) => c.get(path, PurchaseOrderSchema, undefined, { signal }),
    purchaseOrderId !== null,
  );
}

export function useGoodsReceipts(purchaseOrderId: string | null = null) {
  const query = purchaseOrderId === null ? all : { ...all, purchaseOrderId };
  return useScopedQuery(
    (s) => queryKeys.m58.goodsReceipts(s, purchaseOrderId),
    (c, signal) => c.get("/goods-receipts", GoodsReceiptPage, query, { signal }),
  );
}

export function useVendorInvoices(purchaseOrderId: string | null = null) {
  const query = purchaseOrderId === null ? all : { ...all, purchaseOrderId };
  return useScopedQuery(
    (s) => queryKeys.m58.vendorInvoices(s, purchaseOrderId),
    (c, signal) => c.get("/vendor-invoices", VendorInvoicePage, query, { signal }),
  );
}

export function usePurchaseThreeWayMatches(purchaseOrderId: string | null = null) {
  const query = purchaseOrderId === null ? all : { ...all, purchaseOrderId };
  return useScopedQuery(
    (s) => queryKeys.m58.purchaseThreeWayMatches(s, purchaseOrderId),
    (c, signal) =>
      c.get("/purchase-three-way-matches", PurchaseThreeWayMatchPage, query, { signal }),
  );
}

function useOnlineProcurementWrite<Variables, Input, Output>(
  target: (variables: Variables) => { path: string; input: Input },
  schema: z.ZodType<Output>,
  keys: (scope: KeyScope, data: Output) => QueryKey[],
) {
  const { client, scope } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (variables: Variables) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const { path, input } = target(variables);
      const data = await client.send("POST", path, input, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all(
        keys(scope, data).map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      return data;
    },
  });
}

function requisitionKeys(scope: KeyScope, requisition: { id: string }) {
  return [
    queryKeys.m58.purchaseRequisitions(scope),
    queryKeys.m58.purchaseRequisition(scope, requisition.id),
  ];
}

export function useCreateRequisition() {
  return useOnlineProcurementWrite(
    (input: PurchaseRequisitionInput) => ({ path: "/purchase-requisitions", input }),
    PurchaseRequisitionSchema,
    requisitionKeys,
  );
}

export function useSetRequisitionStatus() {
  return useOnlineProcurementWrite(
    ({
      requisitionId,
      input,
    }: {
      requisitionId: string;
      input: PurchaseRequisitionStatusInput;
    }) => ({
      path: `/purchase-requisitions/${encodeURIComponent(requisitionId)}/status`,
      input,
    }),
    PurchaseRequisitionSchema,
    requisitionKeys,
  );
}

export function useDecideRequisition() {
  return useOnlineProcurementWrite(
    ({
      requisitionId,
      input,
    }: {
      requisitionId: string;
      input: PurchaseRequisitionDecisionInput;
    }) => ({
      path: `/purchase-requisitions/${encodeURIComponent(requisitionId)}/decision`,
      input,
    }),
    PurchaseRequisitionSchema,
    requisitionKeys,
  );
}

export function useRecordVendorQuote() {
  return useOnlineProcurementWrite(
    (input: VendorQuoteInput) => ({ path: "/vendor-quotes", input }),
    VendorQuoteSchema,
    (s, quote) => [
      queryKeys.m58.vendorQuotes(s, null),
      queryKeys.m58.vendorQuotes(s, quote.requisitionId),
    ],
  );
}

export function useDecideQuoteComparison() {
  return useOnlineProcurementWrite(
    ({
      comparisonId,
      input,
    }: {
      comparisonId: string;
      input: ProcurementQuoteComparisonDecisionInput;
    }) => ({
      path: `/procurement-quote-comparisons/${encodeURIComponent(comparisonId)}/decision`,
      input,
    }),
    ProcurementQuoteComparisonSchema,
    (s, comparison) => [
      queryKeys.m58.procurementQuoteComparisons(s, null),
      queryKeys.m58.procurementQuoteComparisons(s, comparison.requisitionId),
    ],
  );
}

function orderKeys(scope: KeyScope, id: string) {
  return [queryKeys.m58.purchaseOrders(scope), queryKeys.m58.purchaseOrder(scope, id)];
}

export function useRaisePurchaseOrder() {
  return useOnlineProcurementWrite(
    (input: PurchaseOrderInput) => ({ path: "/purchase-orders", input }),
    PurchaseOrderSchema,
    (s, order) => orderKeys(s, order.id),
  );
}

export function useSetPurchaseOrderStatus() {
  return useOnlineProcurementWrite(
    ({ purchaseOrderId, input }: { purchaseOrderId: string; input: PurchaseOrderStatusInput }) => ({
      path: `/purchase-orders/${encodeURIComponent(purchaseOrderId)}/status`,
      input,
    }),
    PurchaseOrderSchema,
    (s, order) => orderKeys(s, order.id),
  );
}

export function useRecordGoodsReceipt() {
  return useOnlineProcurementWrite(
    (input: GoodsReceiptInput) => ({ path: "/goods-receipts", input }),
    GoodsReceiptSchema,
    (s, receipt) => [
      ...orderKeys(s, receipt.purchaseOrderId),
      queryKeys.m58.goodsReceipts(s, null),
      queryKeys.m58.goodsReceipts(s, receipt.purchaseOrderId),
      queryKeys.m57.stockLevels(s, null).slice(0, -1),
      queryKeys.m57.stockMovements(s, null, null).slice(0, -2),
    ],
  );
}

function invoiceKeys(s: KeyScope, orderId: string) {
  return [
    queryKeys.m58.vendorInvoices(s, null),
    queryKeys.m58.vendorInvoices(s, orderId),
    queryKeys.m58.purchaseThreeWayMatches(s, null),
    queryKeys.m58.purchaseThreeWayMatches(s, orderId),
  ];
}

export function useRecordVendorInvoice() {
  return useOnlineProcurementWrite(
    (input: VendorInvoiceInput) => ({ path: "/vendor-invoices", input }),
    VendorInvoiceSchema,
    (s, invoice) => invoiceKeys(s, invoice.purchaseOrderId),
  );
}

export function useDecideVendorInvoice() {
  return useOnlineProcurementWrite(
    ({ invoiceId, input }: { invoiceId: string; input: VendorInvoiceDecisionInput }) => ({
      path: `/vendor-invoices/${encodeURIComponent(invoiceId)}/decision`,
      input,
    }),
    VendorInvoiceSchema,
    (s, invoice) => invoiceKeys(s, invoice.purchaseOrderId),
  );
}
