import {
  FeeReceiptSchema,
  FeeRefundDecisionInputSchema,
  FeeRefundInputSchema,
  FeeRefundSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { invalid, own, upsert } from "./m15Writes";
import { activeStaffId, clash, MANAGE, manages } from "./m18Setup";
import { learnersAt } from "./places";
import { found, get } from "./route";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

/* Refunds and receipts (NEX-807): the same order and errors as `m18/refunds.py`. */

const NEXT: Readonly<Record<string, readonly string[]>> = {
  requested: ["approved", "rejected"],
  approved: ["paid", "rejected"],
};

/** How each payment made in this demo was split over its invoices. */
export const paymentSplits = new Map<string, ReadonlyMap<string, number>>();

const learnerOf = (invoiceId: string) => {
  const invoice = mockDb.feeInvoices.find((row) => row.id === invoiceId);
  return mockDb.learners.find((row) => row.id === invoice?.learnerId);
};

/** A payment whose every invoice belongs to a place where the viewer manages fees. */
function ownPayment(viewer: Viewer, id: string) {
  const payment = ofTenant(mockDb.feePayments, viewer.tenantId).find((row) => row.id === id);
  const mine = payment?.invoiceIds.every((invoiceId) => {
    const learner = learnerOf(invoiceId);
    return learner !== undefined && manages(viewer, learner.institutionId);
  });
  return mine ? payment : undefined;
}

const refundsOf = (paymentId: string) =>
  mockDb.feeRefunds.filter((row) => row.paymentId === paymentId);

export const m18RefundHandlers = [
  writeRoute("post", "/fee-refunds", MANAGE, async ({ viewer, request }) => {
    const input = await readBody(request, FeeRefundInputSchema);
    activeStaffId(viewer);
    const payment = ownPayment(viewer, input.paymentId);
    if (payment?.status !== "succeeded") {
      return invalid("paymentId", "Choose a received payment of your place");
    }
    const taken = refundsOf(payment.id)
      .filter((row) => row.status !== "rejected")
      .reduce((sum, row) => sum + row.amount, 0);
    if (input.amount > payment.amount - taken) {
      invalid("amount", "The refund is more than what is left of the payment");
    }
    const row = FeeRefundSchema.parse({
      ...input,
      id: newId("ref"),
      tenantId: viewer.tenantId,
      status: "requested",
      decidedByStaffProfileId: null,
      decidedAt: null,
      createdAt: new Date().toISOString(),
    });
    mockDb.feeRefunds = [...mockDb.feeRefunds, row];
    await appendAudit(viewer, {
      module: "M18",
      action: "m18.feeRefund.requested",
      targetType: "feeRefund",
      targetId: row.id,
      fields: Object.keys(input),
    });
    return json(row, 201);
  }),
  writeRoute("post", "/fee-refunds/:id/decide", MANAGE, async ({ viewer, request, params }) => {
    const { status } = await readBody(request, FeeRefundDecisionInputSchema);
    const staffId = activeStaffId(viewer);
    const old = own(mockDb.feeRefunds, viewer, params["id"]);
    if (!ownPayment(viewer, old.paymentId)) throw new ApiFailure("not_found");
    if (!NEXT[old.status]?.includes(status)) clash("status", "The refund is not at this step");
    const now = new Date().toISOString();
    const row = FeeRefundSchema.parse({
      ...old,
      status,
      decidedByStaffProfileId: staffId,
      decidedAt: old.createdAt > now ? old.createdAt : now,
    });
    mockDb.feeRefunds = upsert(mockDb.feeRefunds, row);
    await appendAudit(viewer, {
      module: "M18",
      action: `m18.feeRefund.${status}`,
      targetType: "feeRefund",
      targetId: row.id,
      fields: ["status"],
    });
    return json(row);
  }),
];

/** The receipt of one payment; `familyOf` is the family rule that the fee lists use. */
export const receiptHandler = (
  reachOf: (viewer: Viewer) => ReadonlySet<string>,
  isReader: (viewer: Viewer) => boolean,
) =>
  get("/fee-payments/:id/receipt", { module: "M18" }, async ({ viewer, params }) => {
    const reach = reachOf(viewer);
    const payment = own(mockDb.feePayments, viewer, params["id"]);
    const rows = payment.invoiceIds.map((id) => ({
      invoice: found(mockDb.feeInvoices.find((row) => row.id === id)),
      learner: found(learnerOf(id)),
    }));
    if (rows.some(({ learner }) => !reach.has(learner.id))) {
      throw new ApiFailure("not_found");
    }
    if (payment.status !== "succeeded") clash("status", "Only a received payment has a receipt");
    const split = paymentSplits.get(payment.id);
    const names = learnersAt(viewer, "m13.learner.read");
    const named = !isReader(viewer) || rows.every(({ learner }) => names.has(learner.id));
    const place = rows[0]!.learner.institutionId;
    await appendAudit(viewer, {
      module: "M18",
      action: "m18.feeReceipt.printed",
      targetType: "feePayment",
      targetId: payment.id,
      fields: [],
    });
    return json(
      FeeReceiptSchema.parse({
        payment,
        institutionName: mockDb.institutions.find((row) => row.id === place)!.name,
        lines: rows
          .filter(({ invoice }) => !split || split.has(invoice.id))
          .map(({ invoice, learner }) => {
            const person = mockDb.people.find((row) => row.id === learner.personId);
            return {
              invoiceNumber: invoice.invoiceNumber,
              learnerNumber: learner.learnerNumber,
              learnerName: named ? (person?.preferredName ?? person?.legalName ?? null) : null,
              amount: rows.length === 1 ? payment.amount : (split?.get(invoice.id) ?? null),
            };
          }),
        refunded: refundsOf(payment.id)
          .filter((row) => row.status === "paid")
          .reduce((sum, row) => sum + row.amount, 0),
      }),
    );
  });
