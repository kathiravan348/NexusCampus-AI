import * as C from "@nexus/contracts";
import { expect, it } from "vitest";
import { ACADEMIC_CALENDARS } from "./calendars";
import { STAFF_EMPLOYMENTS } from "./hr";
import { TENANT } from "./ids";
import { INVENTORY_STORES, STOCK_ITEMS } from "./inventory";
import * as P from "./procurement";
import * as Q from "./procurement-2";
import * as O from "./procurement-orders";
import { ROLE_PROFILES } from "./role-profiles";
import { DEMO_TENANTS, INSTITUTIONS } from "./tenants";

type TenantRow = { tenantId: string; id: string };
type Parser = { safeParse(value: unknown): { error?: unknown } };

const tenantSets: [string, Parser, readonly { tenantId: string; id: string }[]][] = [
  ["vendors", C.VendorSchema, P.VENDORS],
  ["requisitions", C.PurchaseRequisitionSchema, P.PURCHASE_REQUISITIONS],
  ["quotes", C.VendorQuoteSchema, Q.VENDOR_QUOTES],
  ["quote comparisons", C.ProcurementQuoteComparisonSchema, Q.PROCUREMENT_QUOTE_COMPARISONS],
  ["purchase orders", C.PurchaseOrderSchema, O.PURCHASE_ORDERS],
  ["goods receipts", C.GoodsReceiptSchema, O.GOODS_RECEIPTS],
  ["vendor invoices", C.VendorInvoiceSchema, O.VENDOR_INVOICES],
];

function ref<T extends TenantRow>(rows: readonly T[], id: string, tenantId: string): T {
  const row = rows.find((candidate) => candidate.id === id && candidate.tenantId === tenantId);
  if (!row) throw new Error(`Missing fixture reference ${id} in ${tenantId}`);
  return row;
}

function staffRef(id: string | null, tenantId: string) {
  if (id === null) return;
  const profile = ref(ROLE_PROFILES, id, tenantId);
  expect(profile.kind).toBe("staff");
  ref(INSTITUTIONS, profile.institutionId, tenantId);
  expect(
    STAFF_EMPLOYMENTS.some((row) => row.staffProfileId === id && row.tenantId === tenantId),
  ).toBe(true);
}

function unique(keys: readonly string[]) {
  expect(new Set(keys).size).toBe(keys.length);
}

function covers<T, K extends keyof T>(rows: readonly T[], key: K, expected: readonly T[K][]) {
  expect(new Set(rows.map((row) => row[key]))).toEqual(new Set(expected));
}

function datesInYear(tenantId: string, ...values: (string | null)[]) {
  const calendar = ACADEMIC_CALENDARS.find((row) => row.tenantId === tenantId);
  if (!calendar) throw new Error(`Missing calendar for ${tenantId}`);
  for (const value of values) {
    if (value === null) continue;
    const date = value.slice(0, 10);
    expect(date >= calendar.startsOn && date <= calendar.endsOn, `${tenantId}: ${date}`).toBe(true);
  }
}

function assertCleanValue(value: unknown, key: string, context: string) {
  if (typeof value === "string") {
    expect(value, `${context}.${key}`).not.toMatch(/(?:[a-z][a-z\d+.-]*:\/\/|www\.)/i);
    if (value.includes("@")) {
      expect(key, `${context}.${key}`).toBe("contactEmail");
      expect(value, `${context}.${key}`).toMatch(/^[^@\s]+@example\.com$/i);
    }
    expect(value, `${context}.${key}`).not.toMatch(
      /\b(?:[A-Z]{2}\d{2}[A-Z0-9]{10,}|[A-Z]{5}\d{4}[A-Z]|\d{2}-\d{7}|\d{3}-\d{2}-\d{4})\b/,
    );
    if (key !== "phone") expect(value, `${context}.${key}`).not.toMatch(/\d{6,}/);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertCleanValue(item, `${key}[${index}]`, context));
  } else if (value !== null && typeof value === "object") {
    for (const [childKey, childValue] of Object.entries(value)) {
      assertCleanValue(childValue, childKey, context);
    }
  }
}

it.each(tenantSets)("%s parse, have unique IDs and safe values", (name, schema, rows) => {
  expect(rows.length).toBeGreaterThan(0);
  unique(rows.map((row) => row.id));
  for (const row of rows) {
    expect(DEMO_TENANTS.some((tenant) => tenant.tenantId === row.tenantId)).toBe(true);
    expect(schema.safeParse(row).error, row.id ?? name).toBeUndefined();
    assertCleanValue(row, name, row.id);
  }
});

it.each(O.PURCHASE_THREE_WAY_MATCHES)("three-way match %o parses with safe values", (match) => {
  const result = C.PurchaseThreeWayMatchSchema.safeParse(match);
  expect(result.error, match.vendorInvoiceId).toBeUndefined();
  assertCleanValue(match, "match", `${match.purchaseOrderId}:${match.vendorInvoiceId}`);
});

it("covers all 5 demo tenants and every procurement status, decision and match result", () => {
  const allTenants = new Set(Object.values(TENANT));
  for (const [, , rows] of tenantSets) {
    expect(new Set(rows.map((row) => row.tenantId))).toEqual(allTenants);
  }
  const matchTenants = new Set(
    O.PURCHASE_THREE_WAY_MATCHES.map(
      (m) => O.PURCHASE_ORDERS.find((po) => po.id === m.purchaseOrderId)?.tenantId,
    ),
  );
  expect(matchTenants).toEqual(allTenants);
  unique(O.PURCHASE_THREE_WAY_MATCHES.map((m) => `${m.purchaseOrderId}:${m.vendorInvoiceId}`));

  covers(P.VENDORS, "status", C.VendorSchema.shape.status.options);
  covers(P.PURCHASE_REQUISITIONS, "status", C.PurchaseRequisitionSchema.shape.status.options);
  covers(
    Q.PROCUREMENT_QUOTE_COMPARISONS,
    "decision",
    C.ProcurementQuoteComparisonSchema.shape.decision.options,
  );
  covers(O.PURCHASE_ORDERS, "status", C.PurchaseOrderSchema.shape.status.options);
  covers(O.VENDOR_INVOICES, "status", C.VendorInvoiceSchema.shape.status.options);
  covers(
    O.PURCHASE_THREE_WAY_MATCHES,
    "result",
    C.PurchaseThreeWayMatchSchema.shape.result.options,
  );
});

it("links vendors, requisitions, quotes and AI comparisons within each tenant", () => {
  for (const vendor of P.VENDORS) {
    if (vendor.contactEmail !== null) expect(vendor.contactEmail).toMatch(/@example\.com$/);
    if (vendor.taxIdLast4 !== null) expect(vendor.taxIdLast4).toHaveLength(4);
    if (vendor.bankAccountLast4 !== null) expect(vendor.bankAccountLast4).toMatch(/^\d{4}$/);
  }
  for (const req of P.PURCHASE_REQUISITIONS) {
    const inst = ref(INSTITUTIONS, req.institutionId, req.tenantId);
    expect(req.currency).toBe(inst.locale.currency);
    staffRef(req.requestedByStaffProfileId, req.tenantId);
    staffRef(req.decidedByStaffProfileId, req.tenantId);
    datesInYear(req.tenantId, req.submittedAt, req.decidedAt);
    for (const line of req.lines) {
      expect(line.stockItemId).not.toBeNull();
      if (line.stockItemId) ref(STOCK_ITEMS, line.stockItemId, req.tenantId);
    }
  }
  const quotesByReq = new Map<string, Set<string>>();
  for (const quote of Q.VENDOR_QUOTES) {
    const req = ref(P.PURCHASE_REQUISITIONS, quote.requisitionId, quote.tenantId);
    const vendor = ref(P.VENDORS, quote.vendorId, quote.tenantId);
    expect(vendor.status).toBe("active");
    expect(quote.currency).toBe(req.currency);
    datesInYear(quote.tenantId, quote.receivedAt, quote.validUntil);
    const expectedTotal = quote.lines.reduce((sum, line) => {
      const reqLine = req.lines.find((row) => row.lineNo === line.lineNo);
      expect(reqLine).toBeDefined();
      return sum + line.unitPrice * (reqLine?.quantity ?? 0);
    }, 0);
    expect(quote.totalAmount).toBe(expectedTotal);
    const vendors = quotesByReq.get(quote.requisitionId) ?? new Set<string>();
    vendors.add(quote.vendorId);
    quotesByReq.set(quote.requisitionId, vendors);
  }
  expect([...quotesByReq.values()].some((vendors) => vendors.size >= 2)).toBe(true);

  for (const comp of Q.PROCUREMENT_QUOTE_COMPARISONS) {
    ref(P.PURCHASE_REQUISITIONS, comp.requisitionId, comp.tenantId);
    staffRef(comp.decidedByStaffProfileId, comp.tenantId);
    datesInYear(comp.tenantId, comp.createdAt, comp.decidedAt);
    for (const quoteId of comp.rankedQuoteIds) {
      const quote = ref(Q.VENDOR_QUOTES, quoteId, comp.tenantId);
      expect(quote.requisitionId).toBe(comp.requisitionId);
    }
    if (comp.chosenQuoteId) ref(Q.VENDOR_QUOTES, comp.chosenQuoteId, comp.tenantId);
  }
});

it("links purchase orders, goods receipts, invoices and reconciles three-way matches", () => {
  for (const po of O.PURCHASE_ORDERS) {
    const inst = ref(INSTITUTIONS, po.institutionId, po.tenantId);
    const req = ref(P.PURCHASE_REQUISITIONS, po.requisitionId, po.tenantId);
    expect(req.status).toBe("approved");
    expect(po.currency).toBe(inst.locale.currency);
    ref(P.VENDORS, po.vendorId, po.tenantId);
    staffRef(po.issuedByStaffProfileId, po.tenantId);
    datesInYear(po.tenantId, po.issuedAt);
    expect(po.vendorQuoteId).not.toBeNull();
    if (po.vendorQuoteId) {
      const quote = ref(Q.VENDOR_QUOTES, po.vendorQuoteId, po.tenantId);
      expect(quote.requisitionId).toBe(po.requisitionId);
      expect(quote.vendorId).toBe(po.vendorId);
      expect(po.totalAmount).toBe(quote.totalAmount);
      const comp = Q.PROCUREMENT_QUOTE_COMPARISONS.find(
        (row) => row.requisitionId === po.requisitionId,
      );
      expect(comp).toBeDefined();
      const chosen =
        comp?.decision === "overridden" ? comp.chosenQuoteId : comp?.recommendedQuoteId;
      expect(po.vendorQuoteId).toBe(chosen);
    }
    for (const line of po.lines) {
      if (line.stockItemId) ref(STOCK_ITEMS, line.stockItemId, po.tenantId);
    }
  }

  let sawPartial = false;
  for (const grn of O.GOODS_RECEIPTS) {
    const po = ref(O.PURCHASE_ORDERS, grn.purchaseOrderId, grn.tenantId);
    ref(INVENTORY_STORES, grn.storeId, grn.tenantId);
    staffRef(grn.receivedByStaffProfileId, grn.tenantId);
    datesInYear(grn.tenantId, grn.receivedAt, grn.createdAt);
    for (const line of grn.lines) {
      expect(po.lines.some((poLine) => poLine.lineNo === line.lineNo)).toBe(true);
    }
    const ordered = po.lines.reduce((sum, l) => sum + l.quantity, 0);
    const accepted = grn.lines.reduce((sum, l) => sum + l.acceptedQuantity, 0);
    if (accepted < ordered && po.status === "partially_received") sawPartial = true;
  }
  expect(sawPartial).toBe(true);

  for (const inv of O.VENDOR_INVOICES) {
    const po = ref(O.PURCHASE_ORDERS, inv.purchaseOrderId, inv.tenantId);
    expect(inv.vendorId).toBe(po.vendorId);
    expect(inv.currency).toBe(po.currency);
    expect(inv.fileId).not.toBeNull();
    staffRef(inv.approvedByStaffProfileId, inv.tenantId);
    datesInYear(inv.tenantId, inv.invoiceDate, inv.dueDate, inv.approvedAt);
    if (inv.status === "mismatch") {
      expect(inv.rejectionNote).toBeNull();
      const match = O.PURCHASE_THREE_WAY_MATCHES.find((m) => m.vendorInvoiceId === inv.id);
      expect(match && match.result !== "match").toBe(true);
    }
  }

  for (const match of O.PURCHASE_THREE_WAY_MATCHES) {
    const po = O.PURCHASE_ORDERS.find((row) => row.id === match.purchaseOrderId);
    expect(po).toBeDefined();
    if (!po) continue;
    const inv = ref(O.VENDOR_INVOICES, match.vendorInvoiceId, po.tenantId);
    expect(inv.purchaseOrderId).toBe(po.id);
    expect(match.currency).toBe(po.currency);
    expect(match.orderedAmount).toBe(po.totalAmount);
    expect(match.invoicedAmount).toBe(inv.subtotalAmount);
    datesInYear(po.tenantId, match.computedAt);
    const receipts = O.GOODS_RECEIPTS.filter((row) => row.purchaseOrderId === po.id);
    const expectedReceived = po.lines.reduce((sum, poLine) => {
      const acc = receipts.reduce(
        (s, grn) => s + (grn.lines.find((l) => l.lineNo === poLine.lineNo)?.acceptedQuantity ?? 0),
        0,
      );
      const matchLine = match.lines.find((l) => l.lineNo === poLine.lineNo);
      expect(matchLine?.orderedQuantity).toBe(poLine.quantity);
      expect(matchLine?.acceptedQuantity).toBe(acc);
      return sum + acc * poLine.unitPrice;
    }, 0);
    expect(match.receivedAmount).toBe(expectedReceived);
    if (match.result === "quantity_mismatch") {
      const qtyDiff = match.lines.some(
        (l) =>
          l.acceptedQuantity !== l.invoicedQuantity || l.orderedQuantity !== l.acceptedQuantity,
      );
      expect(qtyDiff).toBe(true);
    }
    if (match.result === "price_mismatch") {
      const qtyMatch = match.lines.every(
        (l) => l.orderedQuantity === l.acceptedQuantity && l.orderedQuantity === l.invoicedQuantity,
      );
      expect(qtyMatch).toBe(true);
      expect(match.invoicedAmount).not.toBe(match.orderedAmount);
    }
  }
});
