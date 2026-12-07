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
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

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
