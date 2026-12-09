import { describe, expect, it } from "vitest";
import {
  GoodsReceiptInputSchema,
  GoodsReceiptSchema,
  PurchaseOrderInputSchema,
  PurchaseOrderSchema,
  PurchaseOrderStatusInputSchema,
  PurchaseThreeWayMatchSchema,
  VendorInvoiceDecisionInputSchema,
  VendorInvoiceInputSchema,
  VendorInvoiceSchema,
} from "./index";

const time = "2026-12-07T09:00:00Z";
const earlier = "2026-12-07T08:00:00Z";
const orderLine = {
  lineNo: 1,
  stockItemId: "stock-1",
  description: "  Paper  ",
  quantity: 4,
  unitPrice: 200,
};
const order = {
  id: "po-1",
  tenantId: "tenant-1",
  institutionId: "school-1",
  number: "PO-001",
  requisitionId: "req-1",
  vendorId: "vendor-1",
  vendorQuoteId: null,
  currency: "INR",
  status: "draft",
  lines: [orderLine, { ...orderLine, lineNo: 2, stockItemId: null, quantity: 1, unitPrice: 50 }],
  totalAmount: 850,
  issuedByStaffProfileId: null,
  issuedAt: null,
  cancelReason: null,
  createdAt: time,
  updatedAt: time,
};
const issuance = { issuedByStaffProfileId: "staff-1", issuedAt: time };
const cancellation = { status: "cancelled", cancelReason: "  No longer needed  " };

const receiptLine = {
  lineNo: 1,
  receivedQuantity: 4,
  acceptedQuantity: 4,
  rejectionNote: null,
};
const receipt = {
  id: "receipt-1",
  tenantId: order.tenantId,
  purchaseOrderId: order.id,
  storeId: "store-1",
  receivedByStaffProfileId: "staff-2",
  receivedAt: time,
  lines: [receiptLine],
  deliveryNoteFileId: "file-1",
  createdAt: time,
};
const invoice = {
  id: "invoice-1",
  tenantId: order.tenantId,
  vendorId: order.vendorId,
  purchaseOrderId: order.id,
  invoiceNumber: "  INV-1  ",
  invoiceDate: "2026-12-07",
  dueDate: "2026-12-07",
  currency: order.currency,
  subtotalAmount: 800,
  taxAmount: 50,
  totalAmount: 850,
  fileId: null,
  status: "received",
  approvedByStaffProfileId: null,
  approvedAt: null,
  rejectionNote: null,
  createdAt: time,
  updatedAt: time,
};
const approval = { approvedByStaffProfileId: "staff-3", approvedAt: time };
const matchLine = { lineNo: 1, orderedQuantity: 4, acceptedQuantity: 4, invoicedQuantity: 4 };
const match = {
  purchaseOrderId: order.id,
  vendorInvoiceId: invoice.id,
  currency: order.currency,
  orderedAmount: order.totalAmount,
  receivedAmount: order.totalAmount,
  invoicedAmount: invoice.totalAmount,
  lines: [matchLine, { lineNo: 2, orderedQuantity: 1, acceptedQuantity: 1, invoicedQuantity: 1 }],
  result: "match",
  computedAt: time,
};

describe("M58 order write inputs", () => {
  it("accepts order references and requires a reason only on cancellation", () => {
    const input = { requisitionId: order.requisitionId, vendorQuoteId: "quote-1" };
    const status = PurchaseOrderStatusInputSchema.safeParse;
    expect(PurchaseOrderInputSchema.safeParse(input).success).toBe(true);
    expect(PurchaseOrderInputSchema.safeParse({ ...input, currency: "INR" }).success).toBe(false);
    expect(status(cancellation).success).toBe(true);
    expect(status({ status: "cancelled" }).success).toBe(false);
    expect(status({ ...cancellation, status: "issued" }).success).toBe(false);
  });

  it("validates receipt lines and rejects duplicate line numbers and caller-supplied files", () => {
    const { purchaseOrderId, storeId, receivedAt, lines } = receipt;
    const input = { purchaseOrderId, storeId, receivedAt, lines };
    const parse = GoodsReceiptInputSchema.safeParse;
    expect(parse(input).success).toBe(true);
    expect(parse({ ...input, lines: [receiptLine, receiptLine] }).success).toBe(false);
    expect(parse({ ...input, deliveryNoteFileId: "file-1" }).success).toBe(false);
    expect(parse({ ...input, lines: [{ ...receiptLine, acceptedQuantity: 5 }] }).success).toBe(
      false,
    );
  });

  it("accepts server-priced invoice inputs and rejects bank fields and invalid decisions", () => {
    const { purchaseOrderId, invoiceNumber, invoiceDate, dueDate, taxAmount } = invoice;
    const input = {
      purchaseOrderId,
      invoiceNumber,
      invoiceDate,
      dueDate,
      taxAmount,
      lines: [{ lineNo: 1, quantity: 4, unitPrice: 200 }],
    };
    const parse = VendorInvoiceInputSchema.safeParse;
    const decision = VendorInvoiceDecisionInputSchema.safeParse;
    expect(parse(input).success).toBe(true);
    expect(parse({ ...input, dueDate: "2000-01-01" }).success).toBe(false);
    expect(parse({ ...input, bankAccount: "example", totalAmount: 850 }).success).toBe(false);
    expect(decision({ decision: "rejected", rejectionNote: "Quantity changed" }).success).toBe(
      true,
    );
    expect(decision({ decision: "rejected" }).success).toBe(false);
    expect(decision({ decision: "paid" }).success).toBe(false);
  });
});

describe("PurchaseOrderSchema", () => {
  it("accepts a draft order and trims descriptions", () => {
    expect(PurchaseOrderSchema.parse(order).lines[0]?.description).toBe("Paper");
  });

  it.each(["issued", "partially_received", "received", "closed"])("accepts %s orders", (status) => {
    expect(PurchaseOrderSchema.safeParse({ ...order, ...issuance, status }).success).toBe(true);
  });

  it("accepts cancellation before and after issuance", () => {
    expect(PurchaseOrderSchema.parse({ ...order, ...cancellation }).cancelReason).toBe(
      "No longer needed",
    );
    expect(PurchaseOrderSchema.safeParse({ ...order, ...issuance, ...cancellation }).success).toBe(
      true,
    );
  });

  it.each([
    ["an unbalanced total", { totalAmount: 800 }],
    ["an issued order without an issuance time", { status: "issued", ...issuance, issuedAt: null }],
    ["a cancelled order without a reason", { status: "cancelled" }],
    ["a cancelled order with a partial issuance", { ...cancellation, issuedAt: time }],
    ["a draft with issuance details", issuance],
    ["a draft with a cancellation reason", { cancelReason: "No longer needed" }],
    ["an earlier update", { updatedAt: earlier }],
  ])("rejects %s", (_label, fields) => {
    expect(PurchaseOrderSchema.safeParse({ ...order, ...fields }).success).toBe(false);
  });
});

describe("GoodsReceiptSchema", () => {
  it("accepts full and partial acceptance on the same receipt", () => {
    const partial = { ...receiptLine, lineNo: 2, acceptedQuantity: 1, rejectionNote: "  Torn  " };
    const parsed = GoodsReceiptSchema.parse({ ...receipt, lines: [receiptLine, partial] });
    expect(parsed.lines).toEqual([receiptLine, { ...partial, rejectionNote: "Torn" }]);
    expect(GoodsReceiptSchema.safeParse(receipt).success).toBe(true);
  });

  it.each([
    { acceptedQuantity: 5 },
    { acceptedQuantity: 3 },
    { acceptedQuantity: 3, rejectionNote: "  " },
    { rejectionNote: "Damaged" },
  ])("rejects inconsistent acceptance details %o", (fields) => {
    expect(
      GoodsReceiptSchema.safeParse({ ...receipt, lines: [{ ...receiptLine, ...fields }] }).success,
    ).toBe(false);
  });

  it("compares UTC instants at the supplied precision", () => {
    expect(
      GoodsReceiptSchema.safeParse({ ...receipt, receivedAt: "2026-12-07T09:00:00.0000Z" }).success,
    ).toBe(true);
    expect(
      GoodsReceiptSchema.safeParse({
        ...receipt,
        createdAt: "2026-12-07T09:00:00.0001Z",
        receivedAt: "2026-12-07T09:00:00.0002Z",
      }).success,
    ).toBe(false);
  });
});

describe("VendorInvoiceSchema", () => {
  it.each(["received", "matched", "mismatch"])("accepts %s invoices", (status) => {
    expect(VendorInvoiceSchema.parse({ ...invoice, status }).invoiceNumber).toBe("INV-1");
  });

  it.each(["approved", "paid"])("accepts %s invoices", (status) => {
    expect(VendorInvoiceSchema.safeParse({ ...invoice, ...approval, status }).success).toBe(true);
  });

  it("accepts a rejected invoice with a note", () => {
    expect(
      VendorInvoiceSchema.safeParse({ ...invoice, status: "rejected", rejectionNote: "Duplicate" })
        .success,
    ).toBe(true);
  });

  it.each([
    ["an unbalanced total", { totalAmount: 800 }],
    ["an early due date", { dueDate: "2026-12-06" }],
    ["an approved invoice without an approver", { status: "approved", approvedAt: time }],
    [
      "a paid invoice without an approval time",
      { status: "paid", approvedByStaffProfileId: "staff-3" },
    ],
    ["a received invoice with approval details", approval],
    ["a rejected invoice without a note", { status: "rejected" }],
    ["a received invoice with a rejection note", { rejectionNote: "Duplicate" }],
    ["an earlier update", { updatedAt: earlier }],
    ["bank details", { bankAccountNumber: "unexpected" }],
    ["an extra key", { extra: true }],
  ])("rejects %s", (_label, fields) => {
    expect(VendorInvoiceSchema.safeParse({ ...invoice, ...fields }).success).toBe(false);
  });
});

describe("PurchaseThreeWayMatchSchema", () => {
  const fewerAccepted = { ...matchLine, acceptedQuantity: 3 };

  it.each([
    ["match", {}],
    ["quantity_mismatch", { lines: [fewerAccepted] }],
    ["price_mismatch", { invoicedAmount: 950 }],
  ])("accepts %s", (result, fields) => {
    const parsed = PurchaseThreeWayMatchSchema.safeParse({ ...match, ...fields, result });
    expect(parsed.success).toBe(true);
  });

  it.each([
    { lines: [matchLine, { ...fewerAccepted, lineNo: 2 }] },
    { lines: [{ ...matchLine, invoicedQuantity: 3 }] },
    { invoicedAmount: 950 },
  ])("rejects a match with a discrepancy %o", (fields) => {
    expect(PurchaseThreeWayMatchSchema.safeParse({ ...match, ...fields }).success).toBe(false);
  });
});

describe.each([
  { name: "purchase order", schema: PurchaseOrderSchema, record: order, line: orderLine },
  { name: "goods receipt", schema: GoodsReceiptSchema, record: receipt, line: receiptLine },
  { name: "three-way match", schema: PurchaseThreeWayMatchSchema, record: match, line: matchLine },
])("$name strictness and line limits", ({ schema, record, line }) => {
  it("rejects extra keys in the record and on a line", () => {
    expect(schema.safeParse({ ...record, extra: true }).success).toBe(false);
    expect(schema.safeParse({ ...record, lines: [{ ...line, extra: true }] }).success).toBe(false);
  });

  it.each([
    ["duplicate line numbers", [line, line]],
    ["zero lines", []],
    ["51 lines", Array.from({ length: 51 }, (_value, index) => ({ ...line, lineNo: index + 1 }))],
  ] as const)("rejects %s", (_label, lines) => {
    const parsed = schema.safeParse({ ...record, lines });
    expect(parsed.error?.issues.some((issue) => issue.path.join(".") === "lines")).toBe(true);
  });
});
