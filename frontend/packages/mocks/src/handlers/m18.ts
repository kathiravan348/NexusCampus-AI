import {
  ConcessionSchema,
  FeeHeadSchema,
  FeeInvoiceSchema,
  FeePaymentInputSchema,
  FeePaymentSchema,
  FeePlanSchema,
  FeeRefundSchema,
  pageSchema,
  type FeeInvoice,
} from "@nexus/contracts";
import { HttpResponse, http, type JsonBodyType } from "msw";
import {
  ApiFailure,
  entitled,
  failureResponse,
  familyOf,
  ofTenant,
  readViewer,
  tenantDate,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { hiddenFrom } from "./live";
import { m18BillingHandlers } from "./m18Billing";
import { isOpen, oneOf } from "./m18Filters";
import { m18RefundHandlers, paymentSplits, receiptHandler } from "./m18Refunds";
import { activeStaffId, m18SetupHandlers } from "./m18Setup";
import { learnersAt } from "./places";
import { API_BASE, found, get, list, param, type RouteContext } from "./route";

const M = { module: "M18" } as const;
const READ = "m18.fees.read";
const MANAGE = "m18.fees.manage";
const staff = { ...M, permission: READ };

const paymentReceipts = new Map<string, string>();

function isStaff(viewer: Viewer): boolean {
  return ofTenant(mockDb.roleProfiles, viewer.tenantId).some(
    (row) => row.kind === "staff" && row.personId === viewer.personId,
  );
}

function nextReceiptNumber(tenantId: string): string {
  const existing = ofTenant(mockDb.feePayments, tenantId);
  let max = existing.length;
  for (const row of existing) {
    const match = /^R-(\d{6})$/.exec(row.receiptNumber);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `R-${String(max + 1).padStart(6, "0")}`;
}

const learnerPlace = (id: string) =>
  mockDb.learners.find((row) => row.id === id)?.institutionId ?? "";

/** Family access applies to learner and guardian viewers, including learner self-access. */
export function familyLearnerIds(viewer: Viewer): ReadonlySet<string> {
  if (isStaff(viewer)) throw new ApiFailure("forbidden");
  const people = familyOf(viewer);
  const ids = new Set(
    ofTenant(mockDb.learners, viewer.tenantId)
      .filter((row) => people.has(row.personId))
      .map((row) => row.id),
  );
  if (ids.size === 0) throw new ApiFailure("forbidden");
  const hidden = hiddenFrom(viewer);
  return new Set([...ids].filter((id) => !hidden.has(learnerPlace(id))));
}

export function readLearnerFilter(ctx: RouteContext, reach: ReadonlySet<string>) {
  const learnerId = param(ctx.url, "learnerId");
  if (learnerId !== null) {
    found(reach.has(learnerId) ? learnerId : undefined);
  }
  return learnerId;
}

/** Learners whose fees the viewer may see: at the places of the right, or the own family. */
const reachOf = (viewer: Viewer) =>
  viewer.permissions.has(READ) ? learnersAt(viewer, READ) : familyLearnerIds(viewer);

/** Payments of which every invoice is in reach: a combined one shows its total and all invoice ids. */
function paymentsWithin(viewer: Viewer) {
  const reach = reachOf(viewer);
  const invoices = new Set(
    ofTenant(mockDb.feeInvoices, viewer.tenantId)
      .filter((row) => reach.has(row.learnerId))
      .map((row) => row.id),
  );
  const payments = ofTenant(mockDb.feePayments, viewer.tenantId).filter((row) =>
    row.invoiceIds.every((id) => invoices.has(id)),
  );
  return { invoices, payments };
}

export const m18Handlers = [
  ...m18SetupHandlers,
  ...m18BillingHandlers,
  ...m18RefundHandlers,
  receiptHandler(reachOf, (viewer) => viewer.permissions.has(READ)),
  get("/fee-heads", staff, (ctx) =>
    list(ctx, ofTenant(mockDb.feeHeads, ctx.viewer.tenantId), pageSchema(FeeHeadSchema)),
  ),
  get("/fee-plans", staff, (ctx) =>
    list(ctx, ofTenant(mockDb.feePlans, ctx.viewer.tenantId), pageSchema(FeePlanSchema)),
  ),
  get("/concessions", staff, (ctx) => {
    const reach = reachOf(ctx.viewer);
    const rows = ofTenant(mockDb.concessions, ctx.viewer.tenantId);
    return list(
      ctx,
      rows.filter((row) => reach.has(row.learnerId)).reverse(),
      pageSchema(ConcessionSchema),
    );
  }),
  get("/fee-invoices", M, (ctx) => {
    const { viewer } = ctx;
    const reach = reachOf(viewer);
    const learnerId = readLearnerFilter(ctx, reach);
    const status = param(ctx.url, "status");
    const due = oneOf(ctx.url, "due", ["open", "overdue"]);
    const today = tenantDate(viewer.tenantId);
    const invoices = ofTenant(mockDb.feeInvoices, viewer.tenantId).filter(
      (row) =>
        reach.has(row.learnerId) &&
        (learnerId === null || row.learnerId === learnerId) &&
        (status === null || row.status === status) &&
        (due === null || isOpen(row)) &&
        (due !== "overdue" || row.dueOn < today),
    );
    return list(
      ctx,
      invoices.reverse().sort((a, b) => b.issuedOn.localeCompare(a.issuedOn)),
      pageSchema(FeeInvoiceSchema),
    );
  }),
  get("/fee-payments", M, (ctx) => {
    const { invoices, payments } = paymentsWithin(ctx.viewer);
    const invoiceId = param(ctx.url, "invoiceId");
    if (invoiceId !== null) found(invoices.has(invoiceId) ? invoiceId : undefined);
    const refunds = oneOf(ctx.url, "refunds", ["true"]);
    const asked = new Set(mockDb.feeRefunds.map((row) => row.paymentId));
    const rows = payments.filter(
      (row) =>
        (invoiceId === null || row.invoiceIds.includes(invoiceId)) &&
        (refunds === null || asked.has(row.id)),
    );
    return list(
      ctx,
      rows.reverse().sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt)),
      pageSchema(FeePaymentSchema),
    );
  }),
  get("/fee-refunds", staff, (ctx) => {
    const payments = new Set(paymentsWithin(ctx.viewer).payments.map((row) => row.id));
    const refunds = ofTenant(mockDb.feeRefunds, ctx.viewer.tenantId);
    return list(
      ctx,
      refunds.filter((row) => payments.has(row.paymentId)).reverse(),
      pageSchema(FeeRefundSchema),
    );
  }),
  http.post(`*${API_BASE}/fee-payments`, async ({ request }) => {
    const early = await applyScenario(readScenario(request));
    if (early) return early;
    try {
      const viewer = readViewer(request);
      const { tenantId } = viewer;
      if (!entitled(tenantId, "M18")) throw new ApiFailure("module_disabled");
      if (!viewer.permissions.has(MANAGE)) throw new ApiFailure("forbidden");
      activeStaffId(viewer);

      const idempotencyKey = request.headers.get("Idempotency-Key")?.trim() || null;
      const receiptKey = idempotencyKey ? JSON.stringify([tenantId, idempotencyKey]) : null;
      const raw: unknown = await request.json().catch(() => undefined);

      // No await between looking up the receipt and applying the payment.
      const previousId = receiptKey ? paymentReceipts.get(receiptKey) : undefined;
      if (previousId) {
        const previous = mockDb.feePayments.find(
          (row) => row.id === previousId && row.tenantId === tenantId,
        );
        if (previous) return HttpResponse.json(previous as JsonBodyType, { status: 201 });
      }

      const parsed = FeePaymentInputSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ApiFailure(
          "invalid_request",
          parsed.error.issues.map((issue) => ({
            path: String(issue.path[0] ?? ""),
            message: "Invalid fee payment",
          })),
        );
      }
      const input = parsed.data;

      const tenantInvoices = ofTenant(mockDb.feeInvoices, tenantId);
      const invoices: FeeInvoice[] = [];
      const reach = learnersAt(viewer, MANAGE);
      for (const invoiceId of input.invoiceIds) {
        const invoice = tenantInvoices.find((row) => row.id === invoiceId);
        if (
          !invoice ||
          !reach.has(invoice.learnerId) ||
          (invoice.status !== "issued" && invoice.status !== "part_paid")
        ) {
          throw new ApiFailure("invalid_request", [
            { path: "invoiceIds", message: "Invoice is not open for payment" },
          ]);
        }
        if (invoice.currency !== input.currency) {
          throw new ApiFailure("invalid_request", [
            { path: "currency", message: "Currency does not match the selected invoices" },
          ]);
        }
        invoices.push(invoice);
      }

      const totalBalance = invoices.reduce((sum, inv) => sum + (inv.total - inv.paid), 0);
      if (input.amount > totalBalance) {
        throw new ApiFailure("invalid_request", [
          { path: "amount", message: "Amount exceeds remaining balance" },
        ]);
      }

      const firstInvoice = invoices[0];
      const learner = firstInvoice
        ? ofTenant(mockDb.learners, tenantId).find((row) => row.id === firstInvoice.learnerId)
        : undefined;
      if (!learner) {
        throw new ApiFailure("invalid_request", [
          { path: "invoiceIds", message: "Invoice learner not found" },
        ]);
      }

      const ordered = [...invoices].sort(
        (a, b) => a.dueOn.localeCompare(b.dueOn) || a.id.localeCompare(b.id),
      );
      const now = new Date().toISOString();
      let remaining = input.amount;
      const updates: { target: FeeInvoice; next: FeeInvoice }[] = [];
      for (const inv of ordered) {
        if (remaining <= 0) break;
        const applied = Math.min(inv.total - inv.paid, remaining);
        if (applied <= 0) continue;
        remaining -= applied;
        const nextPaid = inv.paid + applied;
        const nextStatus: FeeInvoice["status"] = nextPaid === inv.total ? "paid" : "part_paid";
        const updatedAt = Date.parse(now) >= Date.parse(inv.updatedAt) ? now : inv.updatedAt;
        updates.push({
          target: inv,
          next: FeeInvoiceSchema.parse({
            ...inv,
            paid: nextPaid,
            status: nextStatus,
            updatedAt,
          }),
        });
      }

      const payment = FeePaymentSchema.parse({
        id: `pay-${globalThis.crypto.randomUUID().slice(0, 8)}`,
        tenantId,
        invoiceIds: input.invoiceIds,
        payerPersonId: learner.personId,
        currency: input.currency,
        amount: input.amount,
        method: input.method,
        gatewayReference: null,
        receiptNumber: nextReceiptNumber(tenantId),
        receivedAt: input.receivedAt,
        status: "succeeded",
        deviceId: input.deviceId,
      });

      const before = new Map(updates.map(({ target }) => [target.id, target.paid]));
      for (const { target, next } of updates) {
        Object.assign(target, next);
      }
      mockDb.feePayments.push(payment);
      paymentSplits.set(
        payment.id,
        new Map(updates.map(({ target, next }) => [target.id, next.paid - before.get(target.id)!])),
      );
      if (receiptKey) paymentReceipts.set(receiptKey, payment.id);
      return HttpResponse.json(payment as JsonBodyType, { status: 201 });
    } catch (error) {
      if (error instanceof ApiFailure) return failureResponse(error);
      throw error;
    }
  }),
];
