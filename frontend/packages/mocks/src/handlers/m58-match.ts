import {
  PurchaseThreeWayMatchSchema,
  type GoodsReceipt,
  type PurchaseOrder,
  type VendorInvoiceInput,
} from "@nexus/contracts";
import { invalid } from "./m58-writes";

export function acceptedQuantities(receipts: readonly GoodsReceipt[]) {
  const quantities = new Map<number, number>();
  for (const receipt of receipts) {
    for (const { lineNo, acceptedQuantity } of receipt.lines)
      quantities.set(lineNo, (quantities.get(lineNo) ?? 0) + acceptedQuantity);
  }
  return quantities;
}

export function computeMatch(
  order: PurchaseOrder,
  accepted: ReadonlyMap<number, number>,
  invoice: VendorInvoiceInput,
  vendorInvoiceId: string,
  computedAt: string,
) {
  const invoiced = new Map(invoice.lines.map((line) => [line.lineNo, line]));
  if (invoiced.size !== order.lines.length) invalid("lines");
  let invoicedAmount = 0;
  let receivedAmount = 0;
  let priceMismatch = false;
  const lines = order.lines.map(({ lineNo, quantity, unitPrice }) => {
    const line = invoiced.get(lineNo);
    if (!line) invalid("lines");
    const acceptedQuantity = accepted.get(lineNo) ?? 0;
    invoicedAmount += line.quantity * line.unitPrice;
    receivedAmount += acceptedQuantity * unitPrice;
    priceMismatch ||= line.unitPrice !== unitPrice;
    return { lineNo, orderedQuantity: quantity, acceptedQuantity, invoicedQuantity: line.quantity };
  });
  if (!Number.isSafeInteger(invoicedAmount) || !Number.isSafeInteger(receivedAmount))
    invalid("lines");

  const quantityMismatch = lines.some(
    (line) =>
      line.orderedQuantity !== line.acceptedQuantity ||
      line.orderedQuantity !== line.invoicedQuantity,
  );
  return PurchaseThreeWayMatchSchema.parse({
    purchaseOrderId: order.id,
    vendorInvoiceId,
    currency: order.currency,
    orderedAmount: order.totalAmount,
    receivedAmount,
    invoicedAmount,
    lines,
    result: quantityMismatch ? "quantity_mismatch" : priceMismatch ? "price_mismatch" : "match",
    computedAt,
  });
}
