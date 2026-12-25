import { CurrencyCodeSchema, FeeInvoiceSchema, type Learner } from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { invalid } from "./m15Writes";
import { clash } from "./m18Setup";
import { appendAudit, newId } from "./write";

export interface OpeningInvoice {
  readonly number: string;
  readonly headCode: string;
  readonly currency: string;
  readonly amount: number;
  readonly dueOn: string;
}

/** What a learner still owes from the old system (NEX-809): one issued invoice with the old number. */
export async function openingInvoice(viewer: Viewer, learner: Learner, input: OpeningInvoice) {
  if (!allowedAt(viewer, "m18.fees.manage", learner.institutionId, null)) {
    throw new ApiFailure("not_found");
  }
  if (!CurrencyCodeSchema.safeParse(input.currency).success) {
    invalid("currency", "Use an ISO 4217 currency code");
  }
  const head = ofTenant(mockDb.feeHeads, viewer.tenantId).find(
    (row) =>
      row.institutionId === learner.institutionId &&
      row.active &&
      row.code.toLowerCase() === input.headCode.toLowerCase(),
  );
  if (!head) return invalid("feeHeadCode", "Choose an active fee head of the institution");
  const number = input.number.toLowerCase();
  const taken = ofTenant(mockDb.feeInvoices, viewer.tenantId).some(
    (row) => row.invoiceNumber.toLowerCase() === number,
  );
  if (taken) clash("invoiceNumber", "This invoice number exists already");
  const { timeZone } = mockDb.institutions.find((row) => row.id === learner.institutionId)!.locale;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
  const now = new Date().toISOString();
  const row = FeeInvoiceSchema.parse({
    id: newId("inv"),
    tenantId: viewer.tenantId,
    learnerId: learner.id,
    invoiceNumber: input.number,
    currency: input.currency,
    issuedOn: input.dueOn < today ? input.dueOn : today,
    dueOn: input.dueOn,
    lines: [
      {
        feeHeadId: head.id,
        description: head.name.slice(0, 120),
        amount: input.amount,
        discount: 0,
        tax: 0,
      },
    ],
    total: input.amount,
    paid: 0,
    status: "issued",
    createdAt: now,
    updatedAt: now,
  });
  mockDb.feeInvoices = [...mockDb.feeInvoices, row];
  await appendAudit(viewer, {
    module: "M18",
    action: "m18.feeInvoice.imported",
    targetType: "feeInvoice",
    targetId: row.id,
    fields: ["learnerId", "invoiceNumber", "currency", "dueOn", "lines", "total"],
  });
}
