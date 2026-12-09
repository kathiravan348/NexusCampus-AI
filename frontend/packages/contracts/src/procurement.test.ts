import { describe, expect, it } from "vitest";
import {
  ProcurementQuoteComparisonDecisionInputSchema,
  ProcurementQuoteComparisonSchema,
  PurchaseRequisitionDecisionInputSchema,
  PurchaseRequisitionInputSchema,
  PurchaseRequisitionSchema,
  PurchaseRequisitionStatusInputSchema,
  VendorQuoteInputSchema,
  VendorQuoteSchema,
  VendorSchema,
} from "./procurement";

const createdAt = "2026-12-07T09:00:00Z";
const updatedAt = "2026-12-07T10:00:00Z";
const submittedAt = "2026-12-07T09:30:00Z";
const decidedAt = "2026-12-07T09:45:00Z";
const earlier = "2026-12-07T08:59:59Z";
const staffDecision = { decidedByStaffProfileId: "approver-1", decidedAt };

const vendor = {
  id: "vendor-1",
  tenantId: "tenant-1",
  name: "Paper Supply",
  code: "PAPER-1",
  contactName: "Sam Rao",
  contactEmail: "sales@example.test",
  phone: " +919876543210 ",
  taxIdLast4: "AB12",
  bankAccountLast4: "0123",
  einvoiceProviderKey: "demo_einvoice",
  externalRef: " ext-1 ",
  status: "active",
  createdAt,
  updatedAt,
};

const stockLine = {
  lineNo: 1,
  stockItemId: "stock-1",
  description: " Recycled paper ",
  quantity: 4,
  estimatedUnitCost: 5000,
};
const freeTextLine = {
  lineNo: 2,
  stockItemId: null,
  description: "Storage dividers",
  quantity: 2,
  estimatedUnitCost: 2500,
};
const requisition = {
  id: "requisition-1",
  tenantId: vendor.tenantId,
  institutionId: "institution-1",
  number: "REQ-001",
  requestedByStaffProfileId: "requester-1",
  purpose: " Restock supplies ",
  currency: "INR",
  status: "draft",
  lines: [stockLine, freeTextLine],
  submittedAt: null,
  decidedByStaffProfileId: null,
  decidedAt: null,
  decisionNote: null,
  createdAt,
  updatedAt,
};
const submitted = { ...requisition, status: "submitted", submittedAt };
const approved = { ...submitted, ...staffDecision, status: "approved" };
const rejected = {
  ...submitted,
  ...staffDecision,
  status: "rejected",
  decisionNote: "Over budget",
};

const quoteLine = { lineNo: 1, unitPrice: 4800, leadTimeDays: 3 };
const quote = {
  id: "quote-1",
  tenantId: vendor.tenantId,
  requisitionId: requisition.id,
  vendorId: vendor.id,
  quoteRef: " Q-001 ",
  currency: requisition.currency,
  validUntil: "2026-12-31",
  lines: [quoteLine, { lineNo: 2, unitPrice: 2400, leadTimeDays: null }],
  totalAmount: 24000,
  fileId: "file-1",
  receivedAt: createdAt,
  createdAt,
  updatedAt,
};

const comparison = {
  id: "comparison-1",
  tenantId: vendor.tenantId,
  requisitionId: requisition.id,
  aiGenerated: true,
  rankedQuoteIds: [quote.id, "quote-2"],
  recommendedQuoteId: quote.id,
  reasons: [" Lower total price "],
  createdAt,
  decision: "pending",
  chosenQuoteId: null,
  decidedByStaffProfileId: null,
  decidedAt: null,
};
const accepted = { ...comparison, ...staffDecision, decision: "accepted" };
const overridden = { ...accepted, decision: "overridden", chosenQuoteId: "quote-2" };

describe("M58 requisition write inputs", () => {
  const draft = { purpose: requisition.purpose, currency: "INR", lines: requisition.lines };
  const quoteInput = {
    requisitionId: quote.requisitionId,
    vendorId: quote.vendorId,
    quoteRef: quote.quoteRef,
    validUntil: quote.validUntil,
    lines: quote.lines,
  };

  it("requires strict draft fields and unique lines", () => {
    expect(PurchaseRequisitionInputSchema.parse(draft).purpose).toBe("Restock supplies");
    expect(PurchaseRequisitionInputSchema.safeParse({ ...draft, status: "draft" }).success).toBe(
      false,
    );
    expect(
      PurchaseRequisitionInputSchema.safeParse({ ...draft, lines: [stockLine, stockLine] }).success,
    ).toBe(false);
    const status = PurchaseRequisitionStatusInputSchema.safeParse;
    expect(status({ status: "submitted" }).success).toBe(true);
    expect(status({ status: "approved" }).success).toBe(false);
  });

  it("requires a rejection note and preserves an optional approval note", () => {
    const decision = PurchaseRequisitionDecisionInputSchema;
    expect(decision.safeParse({ decision: "rejected" }).success).toBe(false);
    expect(decision.parse({ decision: "approved", note: " Approved " }).note).toBe("Approved");
    expect(decision.safeParse({ decision: "rejected", note: "Budget" }).success).toBe(true);
  });

  it("accepts quote lines and rejects caller-supplied totals and duplicate lines", () => {
    expect(VendorQuoteInputSchema.parse(quoteInput).quoteRef).toBe("Q-001");
    expect(VendorQuoteInputSchema.safeParse({ ...quoteInput, totalAmount: 1 }).success).toBe(false);
    expect(
      VendorQuoteInputSchema.safeParse({ ...quoteInput, lines: [quoteLine, quoteLine] }).success,
    ).toBe(false);
  });

  it("requires a choice only for an override", () => {
    const parse = ProcurementQuoteComparisonDecisionInputSchema.safeParse;
    expect(parse({ decision: "accepted" }).success).toBe(true);
    expect(parse({ decision: "accepted", chosenQuoteId: quote.id }).success).toBe(false);
    expect(parse({ decision: "overridden" }).success).toBe(false);
    expect(parse({ decision: "overridden", chosenQuoteId: quote.id }).success).toBe(true);
  });
});

describe("VendorSchema", () => {
  it("accepts active and blocked vendors and trims contact and reference text", () => {
    expect(VendorSchema.parse(vendor)).toMatchObject({
      status: "active",
      phone: "+919876543210",
      externalRef: "ext-1",
    });
    expect(
      VendorSchema.safeParse({ ...vendor, status: "blocked", contactName: null, phone: null })
        .success,
    ).toBe(true);
  });

  it.each([
    ["an extra key", { extra: true }],
    ["a full bank account number", { bankAccountNumber: "12345678" }],
    ["a full tax id", { taxId: "TAX12345678" }],
    ["a provider secret", { einvoiceProviderSecret: "demo-secret" }],
    ["a lowercase code", { code: "paper-1" }],
    ["five bank digits", { bankAccountLast4: "12345" }],
    ["an update before creation", { updatedAt: earlier }],
  ])("rejects %s", (_label, patch) => {
    expect(VendorSchema.safeParse({ ...vendor, ...patch }).success).toBe(false);
  });

  it("compares UTC instants with different fractional precision", () => {
    expect(
      VendorSchema.safeParse({
        ...vendor,
        createdAt: "2026-12-07T09:00:00.000Z",
        updatedAt: createdAt,
      }).success,
    ).toBe(true);
    expect(
      VendorSchema.safeParse({
        ...vendor,
        createdAt: "2026-12-07T09:00:00.0002Z",
        updatedAt: "2026-12-07T09:00:00.0001Z",
      }).success,
    ).toBe(false);
  });
});

describe("PurchaseRequisitionSchema", () => {
  it.each([requisition, submitted, approved, rejected, { ...submitted, status: "cancelled" }])(
    "accepts a $status requisition with stock and free-text lines",
    (record) => {
      expect(PurchaseRequisitionSchema.parse(record)).toMatchObject({
        purpose: "Restock supplies",
        lines: [{ ...stockLine, description: "Recycled paper" }, freeTextLine],
      });
    },
  );

  it.each([
    ["zero lines", { ...requisition, lines: [] }],
    [
      "51 lines",
      {
        ...requisition,
        lines: Array.from({ length: 51 }, (_, index) => ({ ...stockLine, lineNo: index + 1 })),
      },
    ],
    [
      "duplicate line numbers",
      { ...requisition, lines: [stockLine, { ...freeTextLine, lineNo: 1 }] },
    ],
    ["an extra line key", { ...requisition, lines: [{ ...stockLine, extra: true }] }],
    ["a submitted record without a submission time", { ...submitted, submittedAt: null }],
    ["a draft with a submission time", { ...requisition, submittedAt }],
    ["a submission with decision details", { ...submitted, ...staffDecision }],
    ["a rejected record without a note", { ...rejected, decisionNote: null }],
    [
      "an approval by the requester",
      { ...approved, decidedByStaffProfileId: requisition.requestedByStaffProfileId },
    ],
    ["an approval without a decision time", { ...approved, decidedAt: null }],
    ["a decision before submission", { ...approved, decidedAt: earlier }],
    ["an update before creation", { ...requisition, updatedAt: earlier }],
  ])("rejects %s", (_label, record) => {
    expect(PurchaseRequisitionSchema.safeParse(record).success).toBe(false);
  });
});

describe("VendorQuoteSchema", () => {
  it("accepts a quote with an attachment and terms for both lines", () => {
    expect(VendorQuoteSchema.parse(quote)).toEqual({ ...quote, quoteRef: "Q-001" });
  });

  it.each([
    ["zero lines", { lines: [] }],
    [
      "51 lines",
      { lines: Array.from({ length: 51 }, (_, index) => ({ ...quoteLine, lineNo: index + 1 })) },
    ],
    ["duplicate line numbers", { lines: [quoteLine, quoteLine] }],
    ["an extra line key", { lines: [{ ...quoteLine, quantity: 4 }] }],
    ["a negative price", { lines: [{ ...quoteLine, unitPrice: -1 }] }],
    ["an attachment URL field", { fileUrl: "https://example.test/quote" }],
    ["an update before creation", { updatedAt: earlier }],
  ])("rejects %s", (_label, patch) => {
    expect(VendorQuoteSchema.safeParse({ ...quote, ...patch }).success).toBe(false);
  });
});

describe("ProcurementQuoteComparisonSchema", () => {
  it.each([comparison, accepted, overridden, { ...accepted, decision: "rejected" }])(
    "accepts a $decision comparison",
    (record) => {
      expect(ProcurementQuoteComparisonSchema.parse(record)).toEqual({
        ...record,
        reasons: ["Lower total price"],
      });
    },
  );

  it.each([
    ["one ranked quote", { ...comparison, rankedQuoteIds: [quote.id] }],
    ["duplicate ranked quotes", { ...comparison, rankedQuoteIds: [quote.id, quote.id] }],
    ["a recommendation outside first place", { ...comparison, recommendedQuoteId: "quote-2" }],
    ["an override without a chosen quote", { ...overridden, chosenQuoteId: null }],
    ["an override with an unranked quote", { ...overridden, chosenQuoteId: "quote-3" }],
    ["an override choosing the recommendation", { ...overridden, chosenQuoteId: quote.id }],
    ["an acceptance with a chosen quote", { ...accepted, chosenQuoteId: "quote-2" }],
    ["an acceptance without a person", { ...accepted, decidedByStaffProfileId: null }],
    ["an acceptance without a decision time", { ...accepted, decidedAt: null }],
    [
      "a pending comparison with a decision maker",
      { ...comparison, decidedByStaffProfileId: "approver-1" },
    ],
    ["a decision before creation", { ...accepted, decidedAt: earlier }],
    ["zero reasons", { ...comparison, reasons: [] }],
    ["a missing AI label", { ...comparison, aiGenerated: false }],
    ["an extra order id", { ...accepted, purchaseOrderId: "order-1" }],
  ])("rejects %s", (_label, record) => {
    expect(ProcurementQuoteComparisonSchema.safeParse(record).success).toBe(false);
  });
});
