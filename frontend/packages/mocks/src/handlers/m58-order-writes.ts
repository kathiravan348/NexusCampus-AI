import {
  GoodsReceiptInputSchema,
  GoodsReceiptSchema,
  PurchaseOrderInputSchema,
  PurchaseOrderSchema,
  PurchaseOrderStatusInputSchema,
  StockMovementSchema,
  VendorInvoiceDecisionInputSchema,
  VendorInvoiceInputSchema,
  VendorInvoiceSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { applyStockMovements, inventoryRow, onHandAt } from "./m57";
import { acceptedQuantities, computeMatch } from "./m58-match";
import { invalid, nextNumber, post } from "./m58-writes";
import { found } from "./route";

const MANAGE = ["m58.procurement.manage"];
const INVOICE = [...MANAGE, "m58.invoice.match"];
const uuid = () => globalThis.crypto.randomUUID();

function receiptsFor(tenantId: string, orderId: string) {
  return ofTenant(mockDb.goodsReceipts, tenantId).filter((row) => row.purchaseOrderId === orderId);
}

function orderForInput(tenantId: string, id: string) {
  const order = inventoryRow(mockDb.purchaseOrders, tenantId, id);
  if (!order) invalid("purchaseOrderId");
  return order;
}

const raisePurchaseOrder = post(
  "/purchase-orders",
  PurchaseOrderInputSchema,
  MANAGE,
  ({ tenantId, at, today }, { requisitionId, vendorQuoteId }) => {
    const requisition = inventoryRow(mockDb.purchaseRequisitions, tenantId, requisitionId);
    if (!requisition) invalid("requisitionId");
    const quote = inventoryRow(mockDb.vendorQuotes, tenantId, vendorQuoteId);
    if (!quote || quote.requisitionId !== requisitionId) invalid("vendorQuoteId");
    const vendor = inventoryRow(mockDb.vendors, tenantId, quote.vendorId);
    const orders = ofTenant(mockDb.purchaseOrders, tenantId);
    if (
      requisition.status !== "approved" ||
      quote.validUntil < today ||
      vendor?.status !== "active" ||
      orders.some((order) => order.requisitionId === requisitionId && order.status !== "cancelled")
    )
      throw new ApiFailure("conflict");

    const conflicts = ofTenant(mockDb.procurementQuoteComparisons, tenantId).some((comparison) => {
      if (comparison.requisitionId !== requisitionId || comparison.decision === "rejected")
        return false;
      if (comparison.decision === "pending") return true;
      const chosenId =
        comparison.decision === "accepted"
          ? comparison.recommendedQuoteId
          : comparison.chosenQuoteId;
      return chosenId !== vendorQuoteId;
    });
    if (conflicts) throw new ApiFailure("conflict");

    const prices = new Map(quote.lines.map((line) => [line.lineNo, line.unitPrice]));
    const lines = requisition.lines.map(({ lineNo, stockItemId, description, quantity }) => {
      const unitPrice = prices.get(lineNo);
      if (unitPrice === undefined) invalid("vendorQuoteId");
      return { lineNo, stockItemId, description, quantity, unitPrice };
    });
    const totalAmount = lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
    if (!Number.isSafeInteger(totalAmount)) invalid("vendorQuoteId");
    const order = PurchaseOrderSchema.parse({
      id: uuid(),
      tenantId,
      institutionId: requisition.institutionId,
      number: nextNumber(orders, "PO-"),
      requisitionId,
      vendorId: vendor.id,
      vendorQuoteId,
      currency: requisition.currency,
      status: "draft",
      lines,
      totalAmount,
      issuedAt: null,
      issuedByStaffProfileId: null,
      cancelReason: null,
      createdAt: at,
      updatedAt: at,
    });
    mockDb.purchaseOrders.push(order);
    return { body: order, status: 201 };
  },
);

const setPurchaseOrderStatus = post(
  "/purchase-orders/:id/status",
  PurchaseOrderStatusInputSchema,
  MANAGE,
  ({ tenantId, id, staffId, at }, { status, cancelReason }) => {
    const order = found(inventoryRow(mockDb.purchaseOrders, tenantId, id));
    if (status === "issued") {
      if (order.status !== "draft") throw new ApiFailure("conflict");
    } else if (
      (order.status !== "draft" && order.status !== "issued") ||
      receiptsFor(tenantId, order.id).length > 0
    ) {
      throw new ApiFailure("conflict");
    }
    const updated = PurchaseOrderSchema.parse({
      ...order,
      status,
      cancelReason: cancelReason ?? null,
      issuedAt: status === "issued" ? at : order.issuedAt,
      issuedByStaffProfileId: status === "issued" ? staffId : order.issuedByStaffProfileId,
      updatedAt: at,
    });
    mockDb.purchaseOrders[mockDb.purchaseOrders.indexOf(order)] = updated;
    return { body: updated };
  },
  ({ tenantId, id }) => found(inventoryRow(mockDb.purchaseOrders, tenantId, id)),
);

const recordGoodsReceipt = post(
  "/goods-receipts",
  GoodsReceiptInputSchema,
  MANAGE,
  ({ tenantId, staffId, at }, input) => {
    const { purchaseOrderId, storeId, receivedAt } = input;
    const order = orderForInput(tenantId, purchaseOrderId);
    if (!inventoryRow(mockDb.inventoryStores, tenantId, storeId)?.active) invalid("storeId");
    if (order.status !== "issued" && order.status !== "partially_received")
      throw new ApiFailure("conflict");
    const receipt = GoodsReceiptSchema.safeParse({
      ...input,
      id: uuid(),
      tenantId,
      receivedByStaffProfileId: staffId,
      deliveryNoteFileId: null,
      createdAt: at,
    });
    if (!receipt.success) invalid("receivedAt");
    const accepted = acceptedQuantities(receiptsFor(tenantId, purchaseOrderId));
    const movements = input.lines.flatMap((line, index) => {
      const ordered = order.lines.find((item) => item.lineNo === line.lineNo);
      if (!ordered) invalid(`lines.${index}.lineNo`);
      const quantity = (accepted.get(line.lineNo) ?? 0) + line.acceptedQuantity;
      if (quantity > ordered.quantity) throw new ApiFailure("conflict");
      accepted.set(line.lineNo, quantity);
      if (ordered.stockItemId === null || line.acceptedQuantity === 0) return [];
      if (!inventoryRow(mockDb.stockItems, tenantId, ordered.stockItemId))
        throw new ApiFailure("conflict");
      return [
        StockMovementSchema.parse({
          id: uuid(),
          clientId: uuid(),
          tenantId,
          storeId,
          stockItemId: ordered.stockItemId,
          kind: "receipt",
          quantity: line.acceptedQuantity,
          reason: order.number,
          counterpartStoreId: null,
          issuedToStaffProfileId: null,
          recordedByStaffProfileId: staffId,
          occurredAt: receivedAt,
          createdAt: at,
        }),
      ];
    });
    const complete = order.lines.every((line) => accepted.get(line.lineNo) === line.quantity);
    const updated = PurchaseOrderSchema.parse({
      ...order,
      status: complete ? "received" : "partially_received",
      updatedAt: at,
    });

    // M57 batches require distinct store/item pairs. Validate every resulting level first
    // so duplicate item lines can post separate movements without leaving a partial receipt.
    const levels = new Map<string, number>();
    for (const { stockItemId, quantity } of movements) {
      const previous = levels.get(stockItemId) ?? onHandAt(tenantId, storeId, stockItemId);
      const onHand = previous + quantity;
      if (onHand < 0 || !Number.isSafeInteger(onHand)) throw new ApiFailure("conflict");
      levels.set(stockItemId, onHand);
    }
    for (const movement of movements) applyStockMovements([movement]);
    mockDb.goodsReceipts.push(receipt.data);
    mockDb.purchaseOrders[mockDb.purchaseOrders.indexOf(order)] = updated;
    return { body: receipt.data, status: 201 };
  },
);

const recordVendorInvoice = post(
  "/vendor-invoices",
  VendorInvoiceInputSchema,
  INVOICE,
  ({ tenantId, at }, input) => {
    const order = orderForInput(tenantId, input.purchaseOrderId);
    if (
      order.status !== "issued" &&
      order.status !== "partially_received" &&
      order.status !== "received"
    )
      throw new ApiFailure("conflict");
    if (
      ofTenant(mockDb.vendorInvoices, tenantId).some(
        (row) => row.vendorId === order.vendorId && row.invoiceNumber === input.invoiceNumber,
      )
    )
      throw new ApiFailure("conflict");
    const id = uuid();
    const match = computeMatch(
      order,
      acceptedQuantities(receiptsFor(tenantId, order.id)),
      input,
      id,
      at,
    );
    const totalAmount = match.invoicedAmount + input.taxAmount;
    if (!Number.isSafeInteger(totalAmount)) invalid("taxAmount");
    const invoice = VendorInvoiceSchema.parse({
      id,
      tenantId,
      vendorId: order.vendorId,
      purchaseOrderId: order.id,
      invoiceNumber: input.invoiceNumber,
      invoiceDate: input.invoiceDate,
      dueDate: input.dueDate,
      currency: order.currency,
      subtotalAmount: match.invoicedAmount,
      taxAmount: input.taxAmount,
      totalAmount,
      fileId: null,
      status: match.result === "match" ? "matched" : "mismatch",
      approvedAt: null,
      approvedByStaffProfileId: null,
      rejectionNote: null,
      createdAt: at,
      updatedAt: at,
    });
    mockDb.vendorInvoices.push(invoice);
    mockDb.purchaseThreeWayMatches.push(match);
    return { body: invoice, status: 201 };
  },
);

const decideVendorInvoice = post(
  "/vendor-invoices/:id/decision",
  VendorInvoiceDecisionInputSchema,
  INVOICE,
  ({ tenantId, id, at, staffId }, { decision, rejectionNote }) => {
    const invoice = found(inventoryRow(mockDb.vendorInvoices, tenantId, id));
    const approving = decision === "approved";
    if (approving) {
      if (
        invoice.status !== "matched" ||
        !mockDb.purchaseThreeWayMatches.some(
          (row) =>
            row.vendorInvoiceId === invoice.id &&
            row.purchaseOrderId === invoice.purchaseOrderId &&
            row.result === "match",
        )
      )
        throw new ApiFailure("conflict");
    } else if (!["received", "matched", "mismatch"].includes(invoice.status)) {
      throw new ApiFailure("conflict");
    }
    const updated = VendorInvoiceSchema.parse({
      ...invoice,
      status: decision,
      approvedAt: approving ? at : null,
      approvedByStaffProfileId: approving ? staffId : null,
      rejectionNote: rejectionNote ?? null,
      updatedAt: at,
    });
    mockDb.vendorInvoices[mockDb.vendorInvoices.indexOf(invoice)] = updated;
    return { body: updated };
  },
  ({ tenantId, id }) => found(inventoryRow(mockDb.vendorInvoices, tenantId, id)),
);

export const m58OrderWriteHandlers = [
  raisePurchaseOrder,
  setPurchaseOrderStatus,
  recordGoodsReceipt,
  recordVendorInvoice,
  decideVendorInvoice,
];
