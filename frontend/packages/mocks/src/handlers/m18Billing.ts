import {
  FeeInvoicePostInputSchema,
  FeeInvoiceRunInputSchema,
  FeeInvoiceSchema,
  type Concession,
  type FeeInvoiceLine,
  type FeeInvoiceRunInput,
  type FeePlan,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { invalid, own, upsert } from "./m15Writes";
import { activeStaffId, billedAs, clash, isBilled, MANAGE, manages, planOf } from "./m18Setup";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

/* Invoices of one plan instalment (NEX-807): the same sums, order and errors as `m18/billing.py`. */

const WHOLE = 10_000;

/** The part of `amount` between two points of `whole`; exact, because products pass 2^53. */
export function part(amount: number, start: number, end: number, whole = WHOLE): number {
  const cut = (at: number) => (BigInt(amount) * BigInt(at)) / BigInt(whole);
  return Number(cut(end) - cut(start));
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

function invoiceLines(
  plan: FeePlan,
  start: number,
  end: number,
  concessions: readonly Concession[],
): FeeInvoiceLine[] {
  const amounts = plan.lines.map((line) => part(line.amount, start, end));
  const percents = concessions.filter((row) => row.mode === "percent").map((row) => row.value);
  const percent = Math.min(WHOLE, sum(percents));
  const discounts = amounts.map((amount) => part(amount, 0, percent));
  const left = amounts.map((amount, i) => amount - discounts[i]!);
  const fixed = Math.min(
    sum(left),
    sum(
      concessions.filter((row) => row.mode === "fixed").map((row) => part(row.value, start, end)),
    ),
  );
  return plan.lines.map((line, i) => {
    const before = sum(left.slice(0, i));
    const extra = fixed > 0 ? part(fixed, before, before + left[i]!, sum(left)) : 0;
    const discount = discounts[i]! + extra;
    const head = mockDb.feeHeads.find((row) => row.id === line.feeHeadId)!;
    const net = BigInt(amounts[i]! - discount) * BigInt(head.taxRateBasisPoints);
    return {
      feeHeadId: head.id,
      description: head.name.slice(0, 120),
      amount: amounts[i]!,
      discount,
      tax: Number((net + BigInt(WHOLE / 2)) / BigInt(WHOLE)),
    };
  });
}

function learnersOf(viewer: Viewer, input: FeeInvoiceRunInput, plan: FeePlan, today: string) {
  if (
    input.classGroupId !== null &&
    !mockDb.classGroups.some(
      (row) => row.id === input.classGroupId && row.institutionId === plan.institutionId,
    )
  ) {
    invalid("classGroupId", "Choose a class of the institution of the plan");
  }
  const placed = new Set(
    ofTenant(mockDb.enrolments, viewer.tenantId)
      .filter(
        (row) =>
          row.academicYearId === plan.academicYearId &&
          row.status === "active" &&
          (row.effectiveTo === null || row.effectiveTo >= today) &&
          (plan.programId === null || row.programId === plan.programId) &&
          (plan.yearLevelId === null || row.yearLevelId === plan.yearLevelId) &&
          (input.classGroupId === null
            ? row.learnerId === input.learnerId
            : row.classGroupId === input.classGroupId),
      )
      .map((row) => row.learnerId),
  );
  const rows = ofTenant(mockDb.learners, viewer.tenantId)
    .filter((row) => placed.has(row.id) && row.institutionId === plan.institutionId)
    .sort((a, b) => a.learnerNumber.localeCompare(b.learnerNumber) || a.id.localeCompare(b.id));
  if (rows.length === 0 && input.learnerId !== null) {
    invalid("learnerId", "The plan is not for this learner");
  }
  if (rows.length > 300) clash("classGroupId", "Too many learners for one run");
  return rows;
}

function runOf(viewer: Viewer, input: FeeInvoiceRunInput) {
  activeStaffId(viewer);
  const plan = planOf(viewer, input.feePlanId);
  if (!plan) return invalid("feePlanId", "Choose a fee plan of your place");
  const code = input.instalmentCode.toLowerCase();
  const at = plan.instalments.findIndex((item) => item.code.toLowerCase() === code);
  const item = plan.instalments[at];
  if (!item) return invalid("instalmentCode", "Choose an instalment of the plan");
  const start = sum(plan.instalments.slice(0, at).map((row) => row.sharePercentBasisPoints));
  const end = start + item.sharePercentBasisPoints;
  const zone = mockDb.institutions.find((row) => row.id === plan.institutionId)!.locale.timeZone;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date());
  const rows = learnersOf(viewer, input, plan, today).map((learner) => {
    const lines = invoiceLines(
      plan,
      start,
      end,
      mockDb.concessions.filter(
        (row) =>
          row.feePlanId === plan.id &&
          row.learnerId === learner.id &&
          row.validFrom <= item.dueOn &&
          (row.validTo === null || row.validTo >= item.dueOn),
      ),
    );
    return {
      learnerId: learner.id,
      learnerNumber: learner.learnerNumber,
      lines,
      total: sum(lines.map((line) => line.amount - line.discount + line.tax)),
      billed: isBilled(plan.id, item.code, learner.id),
    };
  });
  const dueOn = item.dueOn > today ? item.dueOn : today;
  return { plan, code: item.code, run: { currency: plan.currency, issuedOn: today, dueOn, rows } };
}

export const m18BillingHandlers = [
  writeRoute("post", "/fee-invoices/preview", MANAGE, async ({ viewer, request }) =>
    json(runOf(viewer, await readBody(request, FeeInvoiceRunInputSchema)).run),
  ),
  writeRoute("post", "/fee-invoices", MANAGE, async ({ viewer, request }) => {
    const input = await readBody(request, FeeInvoicePostInputSchema);
    const { plan, code, run } = runOf(viewer, input);
    const rows = run.rows.filter((row) => !row.billed);
    if (rows.length !== input.count) clash("count", "The learners changed after the preview");
    if (sum(rows.map((row) => row.total)) !== input.total) {
      clash("total", "The amounts changed after the preview");
    }
    const numbers = ofTenant(mockDb.feeInvoices, viewer.tenantId).map((row) =>
      Number(/^INV-(\d{6})$/.exec(row.invoiceNumber)?.[1] ?? 0),
    );
    const next = Math.max(0, ...numbers) + 1;
    const now = new Date().toISOString();
    const invoices = rows.map((row, i) =>
      FeeInvoiceSchema.parse({
        id: newId("inv"),
        tenantId: viewer.tenantId,
        learnerId: row.learnerId,
        invoiceNumber: `INV-${String(next + i).padStart(6, "0")}`,
        currency: run.currency,
        issuedOn: run.issuedOn,
        dueOn: run.dueOn,
        lines: row.lines,
        total: row.total,
        paid: 0,
        status: row.total > 0 ? "issued" : "paid",
        createdAt: now,
        updatedAt: now,
      }),
    );
    mockDb.feeInvoices = [...mockDb.feeInvoices, ...invoices];
    for (const row of invoices) billedAs.set(row.id, { planId: plan.id, code: code.toLowerCase() });
    await appendAudit(viewer, {
      module: "M18",
      action: "m18.feeInvoices.created",
      targetType: "feePlan",
      targetId: plan.id,
      fields: Object.keys(input),
    });
    return json({ invoices }, 201);
  }),
  writeRoute("post", "/fee-invoices/:id/void", MANAGE, async ({ viewer, params }) => {
    activeStaffId(viewer);
    const old = own(mockDb.feeInvoices, viewer, params["id"]);
    const place = mockDb.learners.find((row) => row.id === old.learnerId)?.institutionId;
    if (!place || !manages(viewer, place)) throw new ApiFailure("not_found");
    if (old.paid > 0 || !["draft", "issued", "paid"].includes(old.status)) {
      clash("status", "Only an invoice without payments can be made void");
    }
    const now = new Date().toISOString();
    const updatedAt = old.updatedAt > now ? old.updatedAt : now;
    const row = FeeInvoiceSchema.parse({ ...old, status: "void", updatedAt });
    mockDb.feeInvoices = upsert(mockDb.feeInvoices, row);
    await appendAudit(viewer, {
      module: "M18",
      action: "m18.feeInvoice.voided",
      targetType: "feeInvoice",
      targetId: row.id,
      fields: ["status"],
    });
    return json(row);
  }),
];
