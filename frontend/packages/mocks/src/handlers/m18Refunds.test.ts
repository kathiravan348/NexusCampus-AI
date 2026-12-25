import { FeeReceiptSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER } from "../fixtures";
import { server } from "../node";

async function send(method: string, path: string, body?: unknown, user: string = USER.lsPriya) {
  const answer = await fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.littleSteps,
      [MOCK_HEADER.user]: user,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await answer.json();
  return { status: answer.status, data, path: data.error?.details?.[0]?.path };
}
const ours = <T extends { readonly tenantId: string }>(rows: readonly T[]) =>
  rows.filter((row) => row.tenantId === TENANT.littleSteps);
const REASON = "Family moved away words";

describe("M18 refunds and receipts", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("moves a refund through its steps and never gives back more than was paid", async () => {
    const payment = ours(mockDb.feePayments)[1]!;
    const body = { paymentId: payment.id, amount: payment.amount, reason: REASON };
    expect((await send("POST", "/fee-refunds", { ...body, amount: payment.amount + 1 })).path).toBe(
      "amount",
    );
    expect((await send("POST", "/fee-refunds", { ...body, paymentId: "nope" })).path).toBe(
      "paymentId",
    );
    const made = await send("POST", "/fee-refunds", body);
    expect([made.status, made.data.status]).toEqual([201, "requested"]);
    expect((await send("POST", "/fee-refunds", { ...body, amount: 1 })).path).toBe("amount");
    const path = `/fee-refunds/${made.data.id}/decide`;
    expect((await send("POST", path, { status: "paid" })).status).toBe(409);
    expect((await send("POST", path, { status: "approved" })).data.decidedAt).not.toBeNull();
    expect((await send("POST", path, { status: "paid" })).data.status).toBe("paid");
    expect((await send("POST", path, { status: "rejected" })).status).toBe(409);
    const receipt = await send("GET", `/fee-payments/${payment.id}/receipt`);
    expect(FeeReceiptSchema.parse(receipt.data).refunded).toBe(payment.amount);
    expect(JSON.stringify(mockDb.auditEvents)).not.toContain(REASON);
  });

  it("splits a receipt over its invoices and shows a family only its own", async () => {
    const open = ours(mockDb.feeInvoices).filter((row) => row.paid < row.total);
    const [first, second] = open as [(typeof open)[number], (typeof open)[number]];
    const left = first.total - first.paid;
    const paid = await send("POST", "/fee-payments", {
      invoiceIds: [first.id, second.id],
      currency: first.currency,
      amount: left + 100,
      method: "cash",
      receivedAt: "2026-12-01T09:00:00Z",
      deviceId: null,
    });
    const path = `/fee-payments/${paid.data.id}/receipt`;
    const { data } = await send("GET", path);
    const lines = FeeReceiptSchema.parse(data).lines;
    expect(lines.map((line) => line.amount)).toEqual([left, 100]);
    expect(lines.every((line) => line.learnerName !== null)).toBe(true);
    // Sunita is the parent of both learners; Deepak, once active, of neither.
    mockDb.users = mockDb.users.map((row) =>
      row.id === USER.lsDeepak ? { ...row, status: "active" } : row,
    );
    expect((await send("GET", path, undefined, USER.lsSunita)).data.lines).toEqual(lines);
    expect((await send("GET", path, undefined, USER.lsDeepak)).status).toBe(404);
    expect((await send("GET", path, undefined, USER.lsArjun)).status).toBe(403);
    // With an invoice of another family in it, the receipt is for staff only.
    const other = ours(mockDb.feeInvoices).find((row) => row.learnerId === LEARNER.lsKavya)!;
    mockDb.feePayments.find((row) => row.id === paid.data.id)!.invoiceIds.push(other.id);
    expect((await send("GET", path, undefined, USER.lsSunita)).status).toBe(404);
  });
});
