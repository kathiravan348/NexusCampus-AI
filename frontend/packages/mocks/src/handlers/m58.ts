import {
  GoodsReceiptSchema,
  ProcurementQuoteComparisonSchema,
  PurchaseOrderSchema,
  PurchaseRequisitionSchema,
  PurchaseThreeWayMatchSchema,
  VendorInvoiceSchema,
  VendorQuoteSchema,
  VendorSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { found, get, list, ok, param } from "./route";

const READ = { module: "M58", permission: "m58.procurement.read" } as const;
const MANAGE = { module: "M58", permission: "m58.procurement.manage" } as const;
const INVOICE = {
  module: "M58",
  permission: ["m58.procurement.manage", "m58.invoice.match"],
} as const;

function canManage(viewer: Viewer): boolean {
  return viewer.permissions.has("m58.procurement.manage");
}

function ownStaffProfileId(viewer: Viewer): string | null {
  return (
    ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
      (profile) => profile.kind === "staff" && profile.personId === viewer.personId,
    )?.id ?? null
  );
}

function tenantFilter(
  rows: readonly { readonly id: string; readonly tenantId: string }[],
  tenantId: string,
  url: URL,
  key: string,
): string | null {
  const id = param(url, key);
  if (id !== null && !ofTenant(rows, tenantId).some((row) => row.id === id)) {
    throw new ApiFailure("not_found");
  }
  return id;
}

export const m58Handlers = [
  get("/vendors", READ, (ctx) =>
    list(ctx, ofTenant(mockDb.vendors, ctx.viewer.tenantId), pageSchema(VendorSchema)),
  ),
  get("/purchase-requisitions", READ, (ctx) => {
    const tenantRows = ofTenant(mockDb.purchaseRequisitions, ctx.viewer.tenantId);
    if (canManage(ctx.viewer)) {
      return list(ctx, tenantRows, pageSchema(PurchaseRequisitionSchema));
    }
    const ownId = ownStaffProfileId(ctx.viewer);
    const rows =
      ownId === null ? [] : tenantRows.filter((row) => row.requestedByStaffProfileId === ownId);
    return list(ctx, rows, pageSchema(PurchaseRequisitionSchema));
  }),
  get("/purchase-requisitions/:id", READ, (ctx) => {
    const row = found(
      ofTenant(mockDb.purchaseRequisitions, ctx.viewer.tenantId).find(
        (item) => item.id === ctx.params["id"],
      ),
    );
    if (!canManage(ctx.viewer)) {
      const ownId = ownStaffProfileId(ctx.viewer);
      if (ownId === null || row.requestedByStaffProfileId !== ownId) {
        throw new ApiFailure("not_found");
      }
    }
    return ok(PurchaseRequisitionSchema, row);
  }),
  get("/vendor-quotes", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const requisitionId = tenantFilter(
      mockDb.purchaseRequisitions,
      tenantId,
      ctx.url,
      "requisitionId",
    );
    const rows = ofTenant(mockDb.vendorQuotes, tenantId).filter(
      (row) => requisitionId === null || row.requisitionId === requisitionId,
    );
    return list(ctx, rows, pageSchema(VendorQuoteSchema));
  }),
  get("/procurement-quote-comparisons", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const requisitionId = tenantFilter(
      mockDb.purchaseRequisitions,
      tenantId,
      ctx.url,
      "requisitionId",
    );
    const rows = ofTenant(mockDb.procurementQuoteComparisons, tenantId).filter(
      (row) => requisitionId === null || row.requisitionId === requisitionId,
    );
    return list(ctx, rows, pageSchema(ProcurementQuoteComparisonSchema));
  }),
  get("/purchase-orders", MANAGE, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.purchaseOrders, ctx.viewer.tenantId),
      pageSchema(PurchaseOrderSchema),
    ),
  ),
  get("/purchase-orders/:id", MANAGE, (ctx) => {
    const row = found(
      ofTenant(mockDb.purchaseOrders, ctx.viewer.tenantId).find(
        (item) => item.id === ctx.params["id"],
      ),
    );
    return ok(PurchaseOrderSchema, row);
  }),
  get("/goods-receipts", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const purchaseOrderId = tenantFilter(
      mockDb.purchaseOrders,
      tenantId,
      ctx.url,
      "purchaseOrderId",
    );
    const rows = ofTenant(mockDb.goodsReceipts, tenantId).filter(
      (row) => purchaseOrderId === null || row.purchaseOrderId === purchaseOrderId,
    );
    return list(ctx, rows, pageSchema(GoodsReceiptSchema));
  }),
  get("/vendor-invoices", INVOICE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const purchaseOrderId = tenantFilter(
      mockDb.purchaseOrders,
      tenantId,
      ctx.url,
      "purchaseOrderId",
    );
    const rows = ofTenant(mockDb.vendorInvoices, tenantId).filter(
      (row) => purchaseOrderId === null || row.purchaseOrderId === purchaseOrderId,
    );
    return list(ctx, rows, pageSchema(VendorInvoiceSchema));
  }),
  get("/purchase-three-way-matches", INVOICE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const tenantOrderIds = new Set(ofTenant(mockDb.purchaseOrders, tenantId).map((po) => po.id));
    const purchaseOrderId = tenantFilter(
      mockDb.purchaseOrders,
      tenantId,
      ctx.url,
      "purchaseOrderId",
    );
    const rows = mockDb.purchaseThreeWayMatches.filter(
      (row) =>
        tenantOrderIds.has(row.purchaseOrderId) &&
        (purchaseOrderId === null || row.purchaseOrderId === purchaseOrderId),
    );
    return list(ctx, rows, pageSchema(PurchaseThreeWayMatchSchema));
  }),
];
