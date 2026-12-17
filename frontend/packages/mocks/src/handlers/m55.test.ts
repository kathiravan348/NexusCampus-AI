import {
  ApiErrorSchema,
  RestockSuggestionSchema,
  ShopOrderSchema,
  ShopProductSchema,
  ShopSaleSchema,
  ShopVariantSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, TENANT, USER, roleId } from "../fixtures";
import { LEARNER } from "../fixtures/ids-stage3";
import {
  RESTOCK_SUGGESTION as R,
  SHOP_ORDER as O,
  SHOP_PRODUCT as P,
  SHOP_SALE as S,
  SHOP_VARIANT as V,
} from "../fixtures/ids-stage6-shop";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;
const ADMINS = [
  [ls, USER.lsPriya],
  [rv, USER.rvHelen],
  [nb, USER.nbRobert],
  [ax, USER.axKarthik],
  [hm, USER.hmWeiLing],
] as const;

const ProductPage = pageSchema(ShopProductSchema);
const VariantPage = pageSchema(ShopVariantSchema);
const OrderPage = pageSchema(ShopOrderSchema);
const SalePage = pageSchema(ShopSaleSchema);
const RestockPage = pageSchema(RestockSuggestionSchema);
const variants = (id: string) => `/shop-products/${id}/variants`;
const order = (id: string) => `/shop-orders/${id}`;

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

function enableShop(tenantId: string) {
  const entitlement = mockDb.entitlements.find(
    (row) => row.tenantId === tenantId && row.moduleId === "M55",
  );
  if (entitlement) entitlement.enabled = true;
  else {
    mockDb.entitlements.push({
      tenantId,
      moduleId: "M55",
      enabled: true,
      source: "plan",
      expiresAt: null,
    });
  }
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status, response.url).toBe(200);
  return schema.parse(await response.json());
}

const ERROR_MESSAGES = {
  forbidden: "You do not have permission for this.",
  invalid_request: "The request is not valid.",
  module_disabled: "This module is not part of the institution's plan.",
  not_found: "Not found.",
} as const;
async function expectError(response: Response, status: number, code: keyof typeof ERROR_MESSAGES) {
  expect(response.status, response.url).toBe(status);
  const { error } = ApiErrorSchema.parse(await response.json());
  expect(error).toEqual({
    code,
    message: ERROR_MESSAGES[code],
    ...(status === 400
      ? { details: [{ path: expect.any(String), message: "Invalid filter value" }] }
      : {}),
  });
}

const ids = (page: { items: readonly { id: string }[] }) => page.items.map((row) => row.id);
function addFamilyOrders() {
  const base = mockDb.shopOrders.find((row) => row.id === O.rvCollection);
  const guardian = mockDb.users.find((row) => row.id === USER.rvGrace);
  const admin = mockDb.users.find((row) => row.id === USER.rvHelen);
  if (!base || !guardian || !admin) throw new Error("Expected Riverside fixtures");

  const onlineOrder = {
    ...base,
    id: "so-test-online",
    placedByPersonId: admin.personId,
    payment: "online",
    status: "paid",
    providerReference: "pay_demo_rv_test",
    learnerId: LEARNER.rvMia,
  } as const;
  mockDb.shopOrders.push(
    onlineOrder,
    {
      ...base,
      id: "so-test-unlinked",
      learnerId: LEARNER.rvLeo,
      placedByPersonId: admin.personId,
    },
    { ...base, id: "so-test-guardian", learnerId: null, placedByPersonId: guardian.personId },
  );
  return onlineOrder;
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M55 read handlers", () => {
  it.each(ADMINS)("serves each endpoint to the admin of %s", async (tenantId, userId) => {
    enableShop(tenantId);
    const read = (path: string) => get(path, userId, tenantId);
    const tenantRows = <T extends { tenantId: string }>(rows: readonly T[]) =>
      rows.filter((row) => row.tenantId === tenantId);

    const products = await parse(await read("/shop-products"), ProductPage);
    expect(products.items).toEqual(
      tenantRows(mockDb.shopProducts).sort((a, b) => a.name.localeCompare(b.name)),
    );
    for (const product of products.items) {
      const page = await parse(await read(variants(product.id)), VariantPage);
      expect(page.items).toEqual(
        tenantRows(mockDb.shopVariants).filter((row) => row.productId === product.id),
      );
    }

    const orders = await parse(await read("/shop-orders"), OrderPage);
    expect(orders.items).toEqual(
      tenantRows(mockDb.shopOrders).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
    for (const row of orders.items) {
      expect(await parse(await read(order(row.id)), ShopOrderSchema)).toEqual(row);
    }
    const sales = await parse(await read("/shop-sales"), SalePage);
    expect(sales.items).toEqual(
      tenantRows(mockDb.shopSales).sort((a, b) => b.at.localeCompare(a.at)),
    );
    const suggestions = await parse(await read("/restock-suggestions"), RestockPage);
    expect(suggestions.items).toEqual(
      tenantRows(mockDb.restockSuggestions).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  });

  it("narrows products by category, campus and active state", async () => {
    expect(ids(await parse(await get("/shop-products?category=books"), ProductPage))).toEqual([
      P.rvWorkbook,
    ]);
    expect(ids(await parse(await get("/shop-products?active=false"), ProductPage))).toEqual([
      P.rvCap,
    ]);
    const otherCampus = mockDb.campuses.find(
      (row) => row.tenantId === rv && row.id !== CAMPUS.riversideNorth,
    );
    if (!otherCampus) throw new Error("Expected a second Riverside campus");
    const products = await get(`/shop-products?campusId=${otherCampus.id}`);
    expect(ids(await parse(products, ProductPage))).toEqual([P.rvWorkbook]);
  });

  it("narrows orders by status and learner", async () => {
    addFamilyOrders();
    expect(ids(await parse(await get("/shop-orders?status=collected"), OrderPage))).toEqual([
      O.rvWallet,
    ]);
    const matching = await get(`/shop-orders?learnerId=${LEARNER.rvOliver}`);
    expect(ids(await parse(matching, OrderPage))).toEqual([O.rvCollection, O.rvWallet]);
  });

  it("sorts sales and suggestions and narrows by kind, decision and campus", async () => {
    const readLs = (path: string) => get(path, USER.lsPriya, ls);
    expect(ids(await parse(await readLs("/shop-sales"), SalePage))).toEqual([S.lsReturn, S.ls]);
    const returns = await readLs("/shop-sales?kind=return");
    expect(ids(await parse(returns, SalePage))).toEqual([S.lsReturn]);
    const sales = await readLs(`/shop-sales?campusId=${CAMPUS.riversideNorth}`);
    expect(ids(await parse(sales, SalePage))).toEqual([]);

    const fixture = mockDb.restockSuggestions.find((row) => row.id === R.rvPending);
    if (!fixture) throw new Error("Expected the Riverside restock fixture");
    mockDb.restockSuggestions.push({
      ...fixture,
      id: "rsg-test-newer",
      decision: "rejected",
      decidedAt: "2026-12-17T11:00:00Z",
      decidedByStaffProfileId: "staff-test",
      createdAt: "2026-12-17T10:00:00Z",
    });
    expect(ids(await parse(await get("/restock-suggestions"), RestockPage))).toEqual([
      "rsg-test-newer",
      R.rvPending,
    ]);
    const pending = await get("/restock-suggestions?decision=pending");
    expect(ids(await parse(pending, RestockPage))).toEqual([R.rvPending]);
    const otherCampus = await get(`/restock-suggestions?campusId=${CAMPUS.littleSteps}`);
    expect(ids(await parse(otherCampus, RestockPage))).toEqual([]);
  });

  it("shows a guardian linked-child and own orders with provider references masked", async () => {
    const onlineOrder = addFamilyOrders();
    const read = (path: string) => get(path, USER.rvGrace);
    const response = await read("/shop-orders");
    expect(response.status).toBe(200);
    const page = await response.json();
    expect(page.items).toEqual([
      expect.objectContaining({ id: O.rvCollection, providerReference: null }),
      { ...onlineOrder, providerReference: null },
      expect.objectContaining({ id: "so-test-guardian", providerReference: null }),
      expect.objectContaining({ id: O.rvWallet, providerReference: null }),
    ]);
    const detail = await read(order(onlineOrder.id));
    expect(detail.status).toBe(200);
    expect(await detail.json()).toEqual({ ...onlineOrder, providerReference: null });
    await expectError(await read(order("so-test-unlinked")), 404, "not_found");
    expect(await parse(await get(order(onlineOrder.id)), ShopOrderSchema)).toEqual(onlineOrder);
  });

  it("limits learners to their own orders and gives unlinked teachers an empty page", async () => {
    addFamilyOrders();
    expect(ids(await parse(await get("/shop-orders", USER.rvOliver), OrderPage))).toEqual([
      O.rvCollection,
      O.rvWallet,
    ]);
    expect(ids(await parse(await get("/shop-orders", USER.rvTom), OrderPage))).toEqual([]);
    await expectError(await get(order(O.rvWallet), USER.rvTom), 404, "not_found");
  });

  it.each([USER.rvGrace, USER.rvOliver, USER.rvTom])(
    "restricts catalog and manager endpoints for %s",
    async (userId) => {
      const variant = mockDb.shopVariants.find((row) => row.id === V.rvWorkbookBookTwo);
      if (!variant) throw new Error("Expected a workbook variant");
      variant.active = false;
      const read = (path: string) => get(path, userId);
      expect(ids(await parse(await read("/shop-products"), ProductPage))).toEqual([
        P.rvPaper,
        P.rvWorkbook,
      ]);
      expect(ids(await parse(await read("/shop-products?active=false"), ProductPage))).toEqual([]);
      expect(ids(await parse(await read(variants(P.rvWorkbook)), VariantPage))).toEqual([
        V.rvWorkbookBookOne,
      ]);
      await expectError(await read(variants(P.rvCap)), 404, "not_found");
      await expectError(await read("/shop-sales"), 403, "forbidden");
      await expectError(await read("/restock-suggestions"), 403, "forbidden");
    },
  );

  it("hides cross-tenant products and orders", async () => {
    await expectError(await get(variants(P.lsPolo)), 404, "not_found");
    await expectError(await get(order(O.lsOnline)), 404, "not_found");
  });

  it.each([
    "/shop-products?category=unknown",
    "/shop-products?campusId=",
    "/shop-products?active=1",
    "/shop-orders?status=unknown",
    "/shop-orders?learnerId=",
    "/shop-sales?kind=unknown",
    "/shop-sales?campusId=",
    "/restock-suggestions?decision=unknown",
    "/restock-suggestions?campusId=",
  ])("rejects malformed filters in %s", async (path) => {
    await expectError(await get(path), 400, "invalid_request");
  });

  it("checks entitlement and permission on every endpoint", async () => {
    const paths = [
      "/shop-products",
      variants(P.rvWorkbook),
      "/shop-orders",
      order(O.rvWallet),
      "/shop-sales",
      "/restock-suggestions",
    ];
    const teacher = mockDb.roles.find((row) => row.id === roleId(rv, "teacher"));
    if (!teacher) throw new Error("Expected the Riverside teacher role");
    teacher.permissions = teacher.permissions.filter((code) => code !== "m55.store.read");
    for (const path of paths) await expectError(await get(path, USER.rvTom), 403, "forbidden");

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M55"),
    );
    for (const path of paths) await expectError(await get(path), 403, "module_disabled");
  });
});
