import {
  GoodsReceiptSchema,
  ProcurementQuoteComparisonSchema,
  PurchaseOrderSchema,
  PurchaseRequisitionSchema,
  PurchaseThreeWayMatchSchema,
  VendorInvoiceSchema,
  VendorQuoteSchema,
  VendorSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { PURCHASE_ORDER as PO, PURCHASE_REQUISITION as PR, TENANT, USER } from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;

const VendorPage = pageSchema(VendorSchema);
const ReqPage = pageSchema(PurchaseRequisitionSchema);
const QuotePage = pageSchema(VendorQuoteSchema);
const CompPage = pageSchema(ProcurementQuoteComparisonSchema);
const PoPage = pageSchema(PurchaseOrderSchema);
const GrnPage = pageSchema(GoodsReceiptSchema);
const InvPage = pageSchema(VendorInvoiceSchema);
const MatchPage = pageSchema(PurchaseThreeWayMatchSchema);

const MANAGE_ONLY_ROUTES = [
  "/vendor-quotes",
  "/procurement-quote-comparisons",
  "/purchase-orders",
  `/purchase-orders/${PO.rvAutumnPaper}`,
  "/goods-receipts",
] as const;

const INVOICE_ROUTES = ["/vendor-invoices", "/purchase-three-way-matches"] as const;

const ALL_ROUTES = [
  "/vendors",
  "/purchase-requisitions",
  `/purchase-requisitions/${PR.rvAutumnPaper}`,
  ...MANAGE_ONLY_ROUTES,
  ...INVOICE_ROUTES,
] as const;

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M58 read handlers", () => {
  it("lists every M58 endpoint across all 5 demo tenants with masked vendor fields", async () => {
    const tenants: readonly [
      tenantId: string,
      userId: string,
      counts: readonly [
        vendors: number,
        reqs: number,
        quotes: number,
        comps: number,
        pos: number,
        grns: number,
        invs: number,
        matches: number,
      ],
    ][] = [
      [ls, USER.lsPriya, [2, 2, 2, 1, 1, 1, 1, 1]],
      [rv, USER.rvHelen, [3, 2, 4, 2, 1, 1, 1, 1]],
      [nb, USER.nbRobert, [2, 3, 4, 2, 1, 1, 2, 1]],
      [ax, USER.axKarthik, [2, 3, 4, 2, 2, 1, 2, 1]],
      [hm, USER.hmWeiLing, [2, 3, 6, 3, 3, 1, 1, 1]],
    ];

    for (const [tenantId, userId, counts] of tenants) {
      const [vN, prN, vqN, qcN, poN, grN, viN, mN] = counts;
      const vendors = await parse(await get("/vendors", userId, tenantId), VendorPage);
      expect(vendors.total).toBe(vN);
      for (const vendor of vendors.items) {
        if (vendor.taxIdLast4 !== null) expect(vendor.taxIdLast4).toMatch(/^[A-Z0-9]{4}$/);
        if (vendor.bankAccountLast4 !== null) {
          expect(vendor.bankAccountLast4).toMatch(/^[0-9]{4}$/);
        }
        expect(Object.keys(vendor)).not.toEqual(
          expect.arrayContaining(["taxId", "bankAccount", "iban", "accountNumber"]),
        );
      }

      const lists: readonly [string, Parser<{ total: number }>, number][] = [
        ["/purchase-requisitions", ReqPage, prN],
        ["/vendor-quotes", QuotePage, vqN],
        ["/purchase-orders", PoPage, poN],
        ["/goods-receipts", GrnPage, grN],
        ["/vendor-invoices", InvPage, viN],
        ["/purchase-three-way-matches", MatchPage, mN],
      ];
      for (const [route, schema, expected] of lists) {
        expect((await parse(await get(route, userId, tenantId), schema)).total).toBe(expected);
      }

      const comps = await parse(
        await get("/procurement-quote-comparisons", userId, tenantId),
        CompPage,
      );
      expect(comps.total).toBe(qcN);
      expect(comps.items.every((item) => item.aiGenerated)).toBe(true);
    }
  });

  it("serves detail routes and narrows list filters by requisition and order", async () => {
    const req = await parse(
      await get(`/purchase-requisitions/${PR.rvAutumnPaper}`),
      PurchaseRequisitionSchema,
    );
    const po = await parse(await get(`/purchase-orders/${PO.rvAutumnPaper}`), PurchaseOrderSchema);
    expect([req.id, po.id]).toEqual([PR.rvAutumnPaper, PO.rvAutumnPaper]);

    const rvQuotes = await parse(
      await get(`/vendor-quotes?requisitionId=${PR.rvAutumnPaper}`),
      QuotePage,
    );
    expect(rvQuotes.items).toHaveLength(2);
    expect(rvQuotes.items.every((q) => q.requisitionId === PR.rvAutumnPaper)).toBe(true);

    const rvComps = await parse(
      await get(`/procurement-quote-comparisons?requisitionId=${PR.rvSouthPaper}`),
      CompPage,
    );
    expect(rvComps.items).toHaveLength(1);
    expect(rvComps.items[0]?.requisitionId).toBe(PR.rvSouthPaper);

    // Apex has two purchase orders: exam (received, matched, invoiced) and winter (issued, invoiced only).
    const axExamGrns = await parse(
      await get(`/goods-receipts?purchaseOrderId=${PO.axExamPencils}`, USER.axKarthik, ax),
      GrnPage,
    );
    const axWinterGrns = await parse(
      await get(`/goods-receipts?purchaseOrderId=${PO.axWinterPencils}`, USER.axKarthik, ax),
      GrnPage,
    );
    expect(axExamGrns.items).toHaveLength(1);
    expect(axWinterGrns.items).toHaveLength(0);

    const axExamInvs = await parse(
      await get(`/vendor-invoices?purchaseOrderId=${PO.axExamPencils}`, USER.axKarthik, ax),
      InvPage,
    );
    const axWinterInvs = await parse(
      await get(`/vendor-invoices?purchaseOrderId=${PO.axWinterPencils}`, USER.axKarthik, ax),
      InvPage,
    );
    expect(axExamInvs.items).toHaveLength(1);
    expect(axExamInvs.items[0]?.purchaseOrderId).toBe(PO.axExamPencils);
    expect(axWinterInvs.items).toHaveLength(1);
    expect(axWinterInvs.items[0]?.purchaseOrderId).toBe(PO.axWinterPencils);

    const axExamMatches = await parse(
      await get(
        `/purchase-three-way-matches?purchaseOrderId=${PO.axExamPencils}`,
        USER.axKarthik,
        ax,
      ),
      MatchPage,
    );
    const axWinterMatches = await parse(
      await get(
        `/purchase-three-way-matches?purchaseOrderId=${PO.axWinterPencils}`,
        USER.axKarthik,
        ax,
      ),
      MatchPage,
    );
    expect(axExamMatches.items).toHaveLength(1);
    expect(axWinterMatches.items).toHaveLength(0);
  });

  it("returns 404 without leaking names or notes for cross-tenant or unknown ids", async () => {
    const missingRoutes = [
      `/purchase-requisitions/${PR.nbLabSupplies}`,
      "/purchase-requisitions/pr-does-not-exist",
      `/vendor-quotes?requisitionId=${PR.nbLabSupplies}`,
      "/vendor-quotes?requisitionId=pr-does-not-exist",
      `/procurement-quote-comparisons?requisitionId=${PR.nbLabSupplies}`,
      `/purchase-orders/${PO.nbLabSupplies}`,
      "/purchase-orders/po-does-not-exist",
      `/goods-receipts?purchaseOrderId=${PO.nbLabSupplies}`,
      `/vendor-invoices?purchaseOrderId=${PO.nbLabSupplies}`,
      `/purchase-three-way-matches?purchaseOrderId=${PO.nbLabSupplies}`,
      "/purchase-three-way-matches?purchaseOrderId=po-does-not-exist",
    ];
    for (const route of missingRoutes) {
      const res = await get(route);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      expect(JSON.stringify(body)).not.toMatch(/Hudson|Mohawk|Elena|Detergent|laboratory|HLS/i);
    }
  });

  it("scopes teachers to vendors and own requisitions and denies manage/match", async () => {
    expect((await parse(await get("/vendors", USER.rvTom), VendorPage)).total).toBe(3);

    const tomReqs = await parse(await get("/purchase-requisitions", USER.rvTom), ReqPage);
    expect(tomReqs.items.map((r) => r.id)).toEqual([PR.rvAutumnPaper]);
    const tomOwn = await parse(
      await get(`/purchase-requisitions/${PR.rvAutumnPaper}`, USER.rvTom),
      PurchaseRequisitionSchema,
    );
    expect(tomOwn.id).toBe(PR.rvAutumnPaper);

    const amiraReqs = await parse(await get("/purchase-requisitions", USER.rvAmira), ReqPage);
    expect(amiraReqs.items.map((r) => r.id)).toEqual([PR.rvSouthPaper]);

    const otherStaffReq = await get(`/purchase-requisitions/${PR.rvSouthPaper}`, USER.rvTom);
    expect(otherStaffReq.status).toBe(404);
    const body = await otherStaffReq.json();
    expect(body).toMatchObject({ error: { code: "not_found" } });
    expect(JSON.stringify(body)).not.toMatch(/Amira|South campus|PR-RV-002/i);

    for (const route of [...MANAGE_ONLY_ROUTES, ...INVOICE_ROUTES]) {
      const res = await get(route, USER.rvTom);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }
  });

  it("allows m58.invoice.match on invoice routes without granting manage routes", async () => {
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter((p) => p !== "m58.procurement.manage");
    }
    for (const route of INVOICE_ROUTES) {
      expect((await get(route)).status).toBe(200);
    }
    for (const route of MANAGE_ONLY_ROUTES) {
      expect((await get(route)).status).toBe(403);
    }
  });

  it("denies guardian and learner on every endpoint and enforces M58 entitlement", async () => {
    for (const userId of [USER.rvGrace, USER.rvOliver]) {
      for (const route of ALL_ROUTES) {
        const res = await get(route, userId);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M58"),
    );
    for (const route of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
