import { CouponSchema, StoreOrderSchema, StoreProductSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER, tenantDate } from "../context";
import { mockDb, resetMockDb } from "../db";
import { COUPON, PERSON, STORE_ORDER, STORE_PRODUCT as PRD, TENANT, USER } from "../fixtures";
import { server } from "../node";

const ax = TENANT.apex;
const hm = TENANT.harmony;

interface SendOptions {
  user?: string;
  tenant?: string;
  key?: string | null;
}

function send(path: string, body: unknown = undefined, options: SendOptions = {}) {
  const { user = USER.axKarthik, tenant = ax, key = globalThis.crypto.randomUUID() } = options;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenant,
    [MOCK_HEADER.user]: user,
    "Content-Type": "application/json",
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  });
}

const asHarmony = { user: USER.hmWeiLing, tenant: hm };
const staffOf = (tenantId: string, personId: string) =>
  mockDb.roleProfiles.find(
    (row) => row.tenantId === tenantId && row.kind === "staff" && row.personId === personId,
  )!;
const product = (id: string) => mockDb.storeProducts.find((row) => row.id === id)!;
const coupon = (id: string) => mockDb.coupons.find((row) => row.id === id)!;
const order = (id: string) => mockDb.storeOrders.find((row) => row.id === id)!;

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M43 store writes — staff", () => {
  it("publishes the AI-drafted draft once and keeps its copy", async () => {
    const before = product(PRD.axAiDraft);
    const key = globalThis.crypto.randomUUID();
    const res = await send(`/store-products/${PRD.axAiDraft}/publish`, undefined, { key });
    expect(res.status).toBe(200);
    const published = StoreProductSchema.parse(await res.json());
    expect(published).toMatchObject({
      status: "published",
      publishedByStaffProfileId: staffOf(ax, PERSON.axKarthik).id,
      copySource: "ai_draft",
      title: before.title,
      description: before.description,
      price: before.price,
    });
    const replay = await send(`/store-products/${PRD.axAiDraft}/publish`, undefined, { key });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(published);
    expect((await send(`/store-products/${PRD.axAiDraft}/publish`)).status).toBe(409);
    expect((await send(`/store-products/${PRD.axCourse}/publish`)).status).toBe(409);
  });

  it("archives a bundle before its course, and publishes a bundle only over published parts", async () => {
    const course = `/store-products/${PRD.hmCourse}/archive`;
    expect((await send(course, undefined, asHarmony)).status).toBe(409);
    const bundle = await send(`/store-products/${PRD.hmBundle}/archive`, undefined, asHarmony);
    expect(bundle.status).toBe(200);
    expect(await bundle.json()).toMatchObject({
      status: "archived",
      publishedByStaffProfileId: product(PRD.hmBundle).publishedByStaffProfileId,
    });
    expect((await send(course, undefined, asHarmony)).status).toBe(200);
    expect(product(PRD.hmCourse).status).toBe("archived");
    expect((await send(course, undefined, asHarmony)).status).toBe(409);

    const draftBundle = {
      ...product(PRD.hmBundle),
      id: "prd-hm-draft-bundle",
      status: "draft" as const,
      publishedByStaffProfileId: null,
    };
    mockDb.storeProducts.push(draftBundle);
    const publish = await send(`/store-products/${draftBundle.id}/publish`, undefined, asHarmony);
    expect(publish.status).toBe(409);
  });

  it("switches a coupon off and on while it is valid and has redemptions left", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-01T06:00:00Z"));
    const path = `/coupons/${COUPON.hmAmount}/active`;
    const off = await send(path, { active: false }, asHarmony);
    expect(off.status).toBe(200);
    const saved = CouponSchema.parse(await off.json());
    expect(saved).toEqual({ ...coupon(COUPON.hmAmount), active: false });
    expect((await send(path, { active: false }, asHarmony)).status).toBe(409);
    expect((await send(path, { active: true }, asHarmony)).status).toBe(200);

    const row = coupon(COUPON.hmAmount);
    mockDb.coupons[mockDb.coupons.indexOf(row)] = {
      ...row,
      active: false,
      maxRedemptions: row.redemptions,
    };
    expect((await send(path, { active: true }, asHarmony)).status).toBe(409);
    vi.setSystemTime(new Date("2027-01-01T00:00:00Z"));
    const expired = { ...coupon(COUPON.hmAmount), maxRedemptions: null };
    mockDb.coupons[mockDb.coupons.indexOf(coupon(COUPON.hmAmount))] = expired;
    expect((await send(path, { active: true }, asHarmony)).status).toBe(409);
  });

  it("refunds a paid order in full through the demo provider only", async () => {
    const before = order(STORE_ORDER.axPaid);
    const key = globalThis.crypto.randomUUID();
    const res = await send(`/store-orders/${STORE_ORDER.axPaid}/refund`, undefined, { key });
    expect(res.status).toBe(200);
    const refunded = StoreOrderSchema.parse(await res.json());
    expect(refunded).toEqual({ ...before, status: "refunded" });
    const replay = await send(`/store-orders/${STORE_ORDER.axPaid}/refund`, undefined, { key });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(refunded);
    expect((await send(`/store-orders/${STORE_ORDER.axPaid}/refund`)).status).toBe(409);
    expect((await send(`/store-orders/${STORE_ORDER.axPending}/refund`)).status).toBe(409);
    const refundedHm = `/store-orders/${STORE_ORDER.hmRefunded}/refund`;
    expect((await send(refundedHm, undefined, asHarmony)).status).toBe(409);

    const fulfilled = order(STORE_ORDER.axFulfilled);
    mockDb.storeOrders[mockDb.storeOrders.indexOf(fulfilled)] = {
      ...fulfilled,
      provider: "cardco",
    };
    const real = await send(`/store-orders/${STORE_ORDER.axFulfilled}/refund`);
    expect(real.status).toBe(409);
    expect(await real.json()).toMatchObject({
      error: { code: "conflict", details: [{ path: "provider", message: "provider_unavailable" }] },
    });
    expect(order(STORE_ORDER.axFulfilled).status).toBe("fulfilled");
  });

  it("rejects invalid coupon bodies without echoing the input", async () => {
    const secret = "4111-card-like-text";
    const path = `/coupons/${COUPON.axPercent}/active`;
    for (const body of [{ active: "no" }, { active: false, note: secret }, undefined]) {
      const res = await send(path, body);
      expect(res.status).toBe(422);
      const text = await res.text();
      expect(text).toContain("Invalid store field");
      expect(text).not.toContain(secret);
    }
    expect(coupon(COUPON.axPercent).active).toBe(true);
  });
});

describe("M43 store writes — deny", () => {
  const routes = [
    [`/store-products/${PRD.axAiDraft}/publish`, undefined],
    [`/store-products/${PRD.axCourse}/archive`, undefined],
    [`/coupons/${COUPON.axPercent}/active`, { active: false }],
    [`/store-orders/${STORE_ORDER.axPaid}/refund`, undefined],
  ] as const;

  it("denies teachers, learners and guardians, and a tenant without M43 first", async () => {
    for (const [path, body] of routes) {
      for (const user of [USER.axSuresh, USER.axArun, USER.axLakshmi]) {
        const res = await send(path, body, { user });
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
      const off = await send(path, body, { user: USER.nbRobert, tenant: TENANT.northbridge });
      expect(off.status).toBe(403);
      expect(await off.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
    expect(product(PRD.axAiDraft).status).toBe("draft");
    expect(order(STORE_ORDER.axPaid).status).toBe("paid");
  });

  it("denies a staff profile that ended yesterday in the institution's zone (D103)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 20:00 UTC on 20 Sep is already 21 Sep in Apex's zone (Kolkata, ahead of UTC).
    vi.setSystemTime(new Date("2026-09-20T20:00:00Z"));
    expect(tenantDate(ax)).toBe("2026-09-21");
    const profile = staffOf(ax, PERSON.axKarthik);
    mockDb.roleProfiles[mockDb.roleProfiles.indexOf(profile)] = {
      ...profile,
      effectiveFrom: "2026-01-01",
      effectiveTo: "2026-09-20",
    };
    for (const [path, body] of routes) {
      expect((await send(path, body)).status).toBe(403);
    }
  });

  it("hides other tenants' rows and needs an Idempotency-Key", async () => {
    for (const path of [
      `/store-products/${PRD.hmCourse}/archive`,
      `/coupons/${COUPON.hmAmount}/active`,
      `/store-orders/${STORE_ORDER.hmRefunded}/refund`,
    ]) {
      expect((await send(path, { active: false })).status).toBe(404);
    }
    const missing = await send(`/store-orders/${STORE_ORDER.axPaid}/refund`, undefined, {
      key: null,
    });
    expect(missing.status).toBe(400);
    expect(order(STORE_ORDER.axPaid).status).toBe("paid");
  });
});
