import {
  ApiErrorSchema,
  GoodsReceiptSchema,
  PurchaseOrderSchema,
  PurchaseThreeWayMatchSchema,
  VendorInvoiceSchema,
  type PurchaseOrder,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  INVENTORY_STORE,
  PURCHASE_ORDER,
  PURCHASE_REQUISITION,
  QUOTE_COMPARISON,
  STOCK_ITEM,
  TENANT,
  USER,
  VENDOR_INVOICE,
} from "../fixtures";
import { server } from "../node";
import { onHandAt } from "./m57";
const tenant = TENANT.riverside;
const requisitionId = PURCHASE_REQUISITION.rvSouthPaper;
const storeId = INVENTORY_STORE.rvNorth;
const orders = "/purchase-orders";
const invoices = "/vendor-invoices";
const receipts = "/goods-receipts";
const note = "Staff-supplied confidential reason";
const orderStatus = (id: string) => `${orders}/${id}/status`;
const invoiceDecision = (id: string) => `${invoices}/${id}/decision`;
const stock = () => onHandAt(tenant, storeId, STOCK_ITEM.rvPaper);
function post(
  path: string,
  body: unknown,
  userId: string = USER.rvHelen,
  key = crypto.randomUUID(),
) {
  return fetch("http://localhost/api/v1" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: userId,
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}
async function expectFailure(response: Response, status: number, path?: string) {
  expect(response.status).toBe(status);
  const raw = await response.text();
  const error = ApiErrorSchema.parse(JSON.parse(raw));
  expect(raw).not.toContain(note);
  if (path)
    expect(error.error.details).toContainEqual({ path, message: "Invalid procurement field" });
}
function quotesForScenario() {
  const comparison = mockDb.procurementQuoteComparisons.find(
    (row) => row.id === QUOTE_COMPARISON.rvSouthPaper,
  );
  if (!comparison) throw new Error("Missing Riverside comparison");
  const chosen = mockDb.vendorQuotes.find((row) => row.id === comparison.recommendedQuoteId);
  const other = mockDb.vendorQuotes.find(
    (row) => row.requisitionId === requisitionId && row.id !== chosen?.id,
  );
  if (!chosen || !other) throw new Error("Missing Riverside quotes");
  chosen.validUntil = "2099-12-31";
  other.validUntil = chosen.validUntil;
  return { chosen, other, comparison };
}
async function approveAndChoose(comparisonId: string) {
  const approve = `/purchase-requisitions/${requisitionId}/decision`;
  const choose = `/procurement-quote-comparisons/${comparisonId}/decision`;
  expect((await post(approve, { decision: "approved" })).status).toBe(200);
  expect((await post(choose, { decision: "accepted" })).status).toBe(200);
}
function receiptFor(
  purchaseOrderId: string,
  quantity: number,
  acceptedQuantity = quantity,
  lineNo = 1,
) {
  const line = {
    lineNo,
    acceptedQuantity,
    receivedQuantity: quantity,
    rejectionNote: acceptedQuantity < quantity ? note : null,
  };
  return { purchaseOrderId, storeId, receivedAt: "2026-12-07T09:00:00Z", lines: [line] };
}
function invoiceFor(order: PurchaseOrder, invoiceNumber: string) {
  return {
    purchaseOrderId: order.id,
    invoiceNumber,
    invoiceDate: "2026-12-07",
    dueDate: "2027-01-07",
    taxAmount: 200,
    lines: order.lines.map(({ lineNo, quantity, unitPrice }) => ({ lineNo, quantity, unitPrice })),
  };
}
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => resetMockDb());
afterAll(() => server.close());
describe("M58 order writes", () => {
  it("requires an approved requisition and a human's selected quote before raising one live order", async () => {
    const { chosen, other, comparison } = quotesForScenario();
    const request = { requisitionId, vendorQuoteId: chosen.id };
    const requisition = mockDb.purchaseRequisitions.find((row) => row.id === requisitionId);
    if (!requisition) throw new Error("Missing Riverside requisition");
    requisition.status = "draft";
    await expectFailure(await post(orders, request), 409);
    requisition.status = "approved";
    await expectFailure(await post(orders, request), 409);
    requisition.status = "submitted";
    await approveAndChoose(comparison.id);
    await expectFailure(await post(orders, { ...request, vendorQuoteId: other.id }), 409);
    const response = await post(orders, request);
    expect(response.status).toBe(201);
    const order = PurchaseOrderSchema.parse(await response.json());
    expect(order).toMatchObject({
      status: "draft",
      vendorQuoteId: chosen.id,
      totalAmount: chosen.totalAmount,
      number: "PO-RV-002",
    });
    expect(order.lines[0]?.unitPrice).toBe(chosen.lines[0]?.unitPrice);
    await expectFailure(await post(orders, request), 409);
    await expectFailure(
      await post(orderStatus(order.id), { status: "cancelled" }),
      422,
      "cancelReason",
    );
    const issued = await post(orderStatus(order.id), { status: "issued" });
    expect(PurchaseOrderSchema.parse(await issued.json())).toMatchObject({
      status: "issued",
      issuedAt: expect.any(String),
    });
    const cancellation = { status: "cancelled", cancelReason: note };
    const cancelled = await post(orderStatus(order.id), cancellation);
    expect(PurchaseOrderSchema.parse(await cancelled.json()).status).toBe("cancelled");
    expect((await post(orders, request)).status).toBe(201);
  });
  it("counts accepted stock once, blocks over-receipts and completes the order", async () => {
    const id = PURCHASE_ORDER.rvAutumnPaper;
    const before = stock();
    const beforeMovements = mockDb.stockMovements.length;
    const key = crypto.randomUUID();
    const input = receiptFor(id, 7, 5);
    const first = await post(receipts, input, USER.rvHelen, key);
    const replay = await post(receipts, input, USER.rvHelen, key);
    expect([first.status, replay.status]).toEqual([201, 201]);
    const row = GoodsReceiptSchema.parse(await first.json());
    expect(await replay.json()).toEqual(row);
    expect(stock()).toBe(before + 5);
    expect(mockDb.stockMovements).toHaveLength(beforeMovements + 1);
    expect(mockDb.stockMovements.at(-1)).toMatchObject({
      kind: "receipt",
      quantity: 5,
      reason: "PO-RV-001",
    });
    expect(mockDb.purchaseOrders.find((order) => order.id === id)?.status).toBe(
      "partially_received",
    );
    const cancellation = { status: "cancelled", cancelReason: note };
    await expectFailure(await post(orderStatus(id), cancellation), 409);
    await expectFailure(await post(receipts, receiptFor(id, 12)), 409);
    await expectFailure(await post(receipts, receiptFor(id, 1, 1, 2)), 422, "lines.0.lineNo");
    expect(stock()).toBe(before + 5);
    expect((await post(receipts, receiptFor(id, 11))).status).toBe(201);
    expect(stock()).toBe(before + 16);
    expect(mockDb.purchaseOrders.find((order) => order.id === id)?.status).toBe("received");
  });

  it("posts duplicate item lines atomically and leaves all rows intact on stock overflow", async () => {
    const id = PURCHASE_ORDER.rvAutumnPaper;
    const order = mockDb.purchaseOrders.find((row) => row.id === id);
    const line = order?.lines[0];
    if (!order || !line) throw new Error("Missing Riverside order line");
    order.lines.push({ ...line, lineNo: 2, quantity: 2 });
    order.totalAmount += line.unitPrice * 2;
    const before = stock();
    const level = mockDb.stockLevels.find(
      (row) => row.storeId === storeId && row.stockItemId === line.stockItemId,
    );
    if (!level) throw new Error("Missing Riverside stock level");
    const first = receiptFor(id, 1);
    const extra = receiptFor(id, 2, 2, 2);
    const input = { ...first, lines: [...first.lines, ...extra.lines] };
    level.onHand = Number.MAX_SAFE_INTEGER - 1;
    const state = () => [
      mockDb.stockLevels,
      mockDb.stockMovements,
      mockDb.goodsReceipts,
      mockDb.purchaseOrders,
    ];
    const beforeOverflow = structuredClone(state());
    await expectFailure(await post(receipts, input), 409);
    expect(state()).toEqual(beforeOverflow);
    level.onHand = before;
    const response = await post(receipts, input);
    expect(response.status).toBe(201);
    expect(stock()).toBe(before + 3);
    expect(mockDb.stockMovements.slice(-2).map((movement) => movement.quantity)).toEqual([1, 2]);
  });

  it("stores quantity and price matches and permits approval only for a matching invoice", async () => {
    const id = PURCHASE_ORDER.rvAutumnPaper;
    const order = mockDb.purchaseOrders.find((row) => row.id === id);
    if (!order) throw new Error("Missing Riverside order");
    const input = invoiceFor(order, "INV-quantity");
    const mismatched = VendorInvoiceSchema.parse(await (await post(invoices, input)).json());
    const matchFor = (invoiceId: string) =>
      PurchaseThreeWayMatchSchema.parse(
        mockDb.purchaseThreeWayMatches.find((row) => row.vendorInvoiceId === invoiceId),
      );
    expect(matchFor(mismatched.id).result).toBe("quantity_mismatch");
    expect((await post(receipts, receiptFor(id, 16))).status).toBe(201);
    const matching = { ...input, invoiceNumber: "INV-match" };
    const recorded = await post(invoices, matching);
    expect(recorded.status).toBe(201);
    const invoice = VendorInvoiceSchema.parse(await recorded.json());
    expect(invoice).toMatchObject({
      status: "matched",
      subtotalAmount: order.totalAmount,
      totalAmount: order.totalAmount + 200,
    });
    expect(matchFor(invoice.id).result).toBe("match");
    const approved = await post(invoiceDecision(invoice.id), { decision: "approved" });
    expect(VendorInvoiceSchema.parse(await approved.json()).status).toBe("approved");
    await expectFailure(await post(invoices, matching), 409);
    const lines = input.lines.map((line) => ({ ...line, unitPrice: line.unitPrice + 1 }));
    const priceResponse = await post(invoices, { ...input, invoiceNumber: "INV-price", lines });
    const priced = VendorInvoiceSchema.parse(await priceResponse.json());
    expect(priced.status).toBe("mismatch");
    expect(matchFor(priced.id).result).toBe("price_mismatch");
    await expectFailure(await post(invoiceDecision(priced.id), { decision: "approved" }), 409);
    const decision = invoiceDecision(priced.id);
    await expectFailure(await post(decision, { decision: "rejected" }), 422, "rejectionNote");
    const rejected = await post(decision, { decision: "rejected", rejectionNote: note });
    expect(VendorInvoiceSchema.parse(await rejected.json()).status).toBe("rejected");
  });

  it("denies unauthorized roles, tenant references and disabled M58 before any write", async () => {
    const orderId = PURCHASE_ORDER.rvAutumnPaper;
    const invoiceId = VENDOR_INVOICE.rvPaperMismatch;
    for (const userId of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
      for (const path of [
        orders,
        orderStatus(orderId),
        receipts,
        invoices,
        invoiceDecision(invoiceId),
      ])
        await expectFailure(await post(path, {}, userId), 403);
    }
    await expectFailure(await post(orderStatus(PURCHASE_ORDER.lsArtSupplies), {}), 404);
    await expectFailure(await post(invoiceDecision(VENDOR_INVOICE.lsArtPaid), {}), 404);
    await expectFailure(
      await post(receipts, { ...receiptFor(orderId, 1), storeId: INVENTORY_STORE.lsMain }),
      422,
      "storeId",
    );
    await expectFailure(
      await post(orderStatus(orderId), { status: "issued", cancelReason: note }),
      422,
      "cancelReason",
    );
    const entitlement = mockDb.entitlements.findIndex(
      (row) => row.tenantId === tenant && row.moduleId === "M58",
    );
    expect(entitlement).toBeGreaterThanOrEqual(0);
    mockDb.entitlements.splice(entitlement, 1);
    await expectFailure(await post(orders, {}), 403);
  });

  it("allows invoice matching without order access and denies replay without active staff", async () => {
    const viewer = mockDb.users.find((row) => row.id === USER.rvTom);
    const assignment = mockDb.roleAssignments.find((row) => row.userId === USER.rvTom);
    const role = mockDb.roles.find((row) => row.id === assignment?.roleId);
    const profile = mockDb.roleProfiles.find(
      (row) => row.kind === "staff" && row.personId === viewer?.personId,
    );
    const order = mockDb.purchaseOrders.find((row) => row.id === PURCHASE_ORDER.rvAutumnPaper);
    if (!role || !profile || !order) throw new Error("Missing matcher test fixture");
    role.permissions.push("m58.invoice.match");
    for (const path of [orders, orderStatus(order.id), receipts])
      await expectFailure(await post(path, {}, USER.rvTom), 403);
    const key = crypto.randomUUID();
    const input = invoiceFor(order, "INV-matcher");
    const recorded = await post(invoices, input, USER.rvTom, key);
    expect(recorded.status).toBe(201);
    const { id } = VendorInvoiceSchema.parse(await recorded.json());
    const reject = { decision: "rejected", rejectionNote: note };
    expect((await post(invoiceDecision(id), reject, USER.rvTom)).status).toBe(200);
    profile.status = "inactive";
    await expectFailure(await post(invoices, input, USER.rvTom, key), 403);
  });
});
