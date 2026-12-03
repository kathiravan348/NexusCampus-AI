import { PackPurchaseSchema, SessionBookingSchema, type PackPurchase } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER, tenantDate } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  CATALOGUE_COURSE,
  CLASS_SESSION,
  FEE_INVOICE,
  LEARNER,
  PACK_PURCHASE,
  PERSON,
  SESSION_BOOKING,
  SESSION_PACK,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const hm = TENANT.harmony;
// 14:00 on 3 December in Asia/Singapore; the scheduled studio session starts on 7 December at 08:00 UTC.
const FROZEN_AT = new Date("2026-12-03T06:00:00Z");
const NEW_INVOICE = "inv-hm-new";
const EXTRA_SESSION = "cls-hm-extra";

interface SendOptions {
  user?: string;
  tenant?: string;
  key?: string | null;
}

function send(path: string, body: unknown = undefined, options: SendOptions = {}) {
  const { user = USER.hmWeiLing, tenant = hm, key = globalThis.crypto.randomUUID() } = options;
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

const purchaseRow = (id: string) => mockDb.packPurchases.find((row) => row.id === id)!;
const bookingRow = (id: string) => mockDb.sessionBookings.find((row) => row.id === id)!;
const sessionRow = (id: string) => mockDb.classSessions.find((row) => row.id === id)!;

function seed() {
  const invoice = mockDb.feeInvoices.find((row) => row.id === FEE_INVOICE.hm[1])!;
  mockDb.feeInvoices.push({
    ...invoice,
    id: NEW_INVOICE,
    learnerId: LEARNER.hmEthan,
    currency: "SGD",
    status: "issued",
  });
  const scheduled = sessionRow(CLASS_SESSION.hmScheduled);
  mockDb.classSessions.push({
    ...scheduled,
    id: EXTRA_SESSION,
    startsAt: "2026-12-10T08:00:00Z",
    endsAt: "2026-12-10T08:45:00Z",
  });
}

const studio = (learnerId: string, feeInvoiceId: string | null = NEW_INVOICE) => ({
  packId: SESSION_PACK.hmStudio,
  learnerId,
  feeInvoiceId,
});

function booking(learnerId: string, purchaseId: string, sessionId: string = EXTRA_SESSION) {
  return {
    clientId: globalThis.crypto.randomUUID(),
    deviceId: null,
    sessionId,
    learnerId,
    purchaseId,
    makeUpForBookingId: null as string | null,
  };
}

async function buyStudio(): Promise<PackPurchase> {
  const res = await send("/pack-purchases", studio(LEARNER.hmEthan));
  expect(res.status).toBe(201);
  return PackPurchaseSchema.parse(await res.json());
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FROZEN_AT);
  seed();
});
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M41 purchase and booking writes — staff", () => {
  it("records a paid pack and a free trial, then refuses a second trial", async () => {
    const key = globalThis.crypto.randomUUID();
    const res = await send("/pack-purchases", studio(LEARNER.hmEthan), { key });
    expect(res.status).toBe(201);
    const paid = PackPurchaseSchema.parse(await res.json());
    expect(paid).toMatchObject({
      sessionsTotal: 4,
      sessionsUsed: 0,
      status: "active",
      feeInvoiceId: NEW_INVOICE,
      expiresOn: "2027-01-02",
    });
    const count = mockDb.packPurchases.length;
    const replay = await send("/pack-purchases", studio(LEARNER.hmRachel), { key });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(paid);
    expect(mockDb.packPurchases).toHaveLength(count);

    const trial = { packId: SESSION_PACK.hmTrial, learnerId: LEARNER.hmRachel, feeInvoiceId: null };
    expect((await send("/pack-purchases", trial)).status).toBe(201);
    expect((await send("/pack-purchases", trial)).status).toBe(409);
    const marcus = { ...trial, learnerId: LEARNER.hmMarcus };
    expect((await send("/pack-purchases", marcus)).status).toBe(409);
  });

  it("books through the outbox once per client id and deducts once", async () => {
    const paid = await buyStudio();
    const input = booking(LEARNER.hmEthan, paid.id);
    const created = await send("/session-bookings", input);
    expect(created.status).toBe(201);
    const row = SessionBookingSchema.parse(await created.json());
    expect(row).toMatchObject({ status: "booked", deductsSession: true, clientId: input.clientId });
    const count = mockDb.sessionBookings.length;
    const replay = await send("/session-bookings", input);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(row);
    expect(mockDb.sessionBookings).toHaveLength(count);
    expect(purchaseRow(paid.id).sessionsUsed).toBe(1);

    const key = globalThis.crypto.randomUUID();
    const cancel = `/session-bookings/${row.id}/cancel`;
    const cancelled = await send(cancel, { by: "institution" }, { key });
    expect(cancelled.status).toBe(200);
    expect(await cancelled.json()).toMatchObject({
      status: "cancelled_by_institution",
      deductsSession: false,
    });
    expect(purchaseRow(paid.id).sessionsUsed).toBe(0);
    expect((await send(cancel, { by: "institution" }, { key })).status).toBe(200);
    expect((await send(cancel, { by: "learner" })).status).toBe(409);
  });

  it("books a make-up without a deduction, once per missed booking", async () => {
    const used = purchaseRow(PACK_PURCHASE.hmActive).sessionsUsed;
    const makeUp = {
      ...booking(LEARNER.hmChloe, PACK_PURCHASE.hmActive),
      makeUpForBookingId: SESSION_BOOKING.hmInstitutionCancelled,
    };
    const res = await send("/session-bookings", makeUp);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ deductsSession: false });
    expect(purchaseRow(PACK_PURCHASE.hmActive).sessionsUsed).toBe(used);
    const again = { ...makeUp, clientId: globalThis.crypto.randomUUID(), sessionId: EXTRA_SESSION };
    expect((await send("/session-bookings", again)).status).toBe(409);
    const madeUp = { ...again, makeUpForBookingId: SESSION_BOOKING.hmMissed };
    expect((await send("/session-bookings", madeUp)).status).toBe(409);
  });

  it("returns a learner's session only 24 hours or more before the start", async () => {
    const paid = await buyStudio();
    const book = async (sessionId: string) =>
      SessionBookingSchema.parse(
        await (
          await send("/session-bookings", booking(LEARNER.hmEthan, paid.id, sessionId))
        ).json(),
      );
    const early = await book(EXTRA_SESSION);
    const late = await book(CLASS_SESSION.hmScheduled);
    expect(purchaseRow(paid.id).sessionsUsed).toBe(2);
    await send(`/session-bookings/${early.id}/cancel`, { by: "learner" });
    expect(purchaseRow(paid.id).sessionsUsed).toBe(1);
    vi.setSystemTime(new Date("2026-12-07T00:00:00Z"));
    const res = await send(`/session-bookings/${late.id}/cancel`, { by: "learner" });
    expect(await res.json()).toMatchObject({
      status: "cancelled_by_learner",
      deductsSession: true,
    });
    expect(purchaseRow(paid.id).sessionsUsed).toBe(1);
  });

  it("refuses full, expired, exhausted, other-course and wrong-kind bookings", async () => {
    const chloe = (sessionId: string) =>
      booking(LEARNER.hmChloe, PACK_PURCHASE.hmActive, sessionId);
    sessionRow(EXTRA_SESSION).capacity = 1;
    await send("/session-bookings", chloe(EXTRA_SESSION));
    expect((await send("/session-bookings", chloe(CLASS_SESSION.hmScheduled))).status).toBe(409);
    const paid = await buyStudio();
    expect((await send("/session-bookings", booking(LEARNER.hmEthan, paid.id))).status).toBe(409);
    const rachel = booking(LEARNER.hmRachel, PACK_PURCHASE.hmExpired, CLASS_SESSION.hmScheduled);
    expect((await send("/session-bookings", rachel)).status).toBe(409);
    const marcus = booking(LEARNER.hmMarcus, PACK_PURCHASE.hmExhausted, CLASS_SESSION.hmScheduled);
    expect((await send("/session-bookings", marcus)).status).toBe(409);
    const scheduled = sessionRow(CLASS_SESSION.hmScheduled);
    mockDb.classSessions.push(
      { ...scheduled, id: "cls-hm-draft", courseId: CATALOGUE_COURSE.hmDraft },
      { ...scheduled, id: "cls-hm-trial-next", kind: "trial" },
    );
    const ethan = (sessionId: string) => booking(LEARNER.hmEthan, paid.id, sessionId);
    expect((await send("/session-bookings", ethan("cls-hm-draft"))).status).toBe(409);
    expect((await send("/session-bookings", ethan("cls-hm-trial-next"))).status).toBe(409);
    expect((await send("/session-bookings", ethan(CLASS_SESSION.hmTrial))).status).toBe(409);
    expect(purchaseRow(paid.id).sessionsUsed).toBe(0);
  });

  it("refuses unusable invoices with 422 and echoes no input", async () => {
    const used = FEE_INVOICE.hm[1];
    const voided = mockDb.feeInvoices.find((row) => row.id === NEW_INVOICE)!;
    for (const body of [
      studio(LEARNER.hmRachel),
      studio(LEARNER.hmChloe, used),
      studio(LEARNER.hmEthan, null),
      { packId: SESSION_PACK.hmTrial, learnerId: LEARNER.hmEthan, feeInvoiceId: NEW_INVOICE },
    ]) {
      expect((await send("/pack-purchases", body)).status).toBe(422);
    }
    mockDb.feeInvoices[mockDb.feeInvoices.indexOf(voided)] = { ...voided, status: "void" };
    expect((await send("/pack-purchases", studio(LEARNER.hmEthan))).status).toBe(422);

    const secret = "learner-private-note";
    for (const [path, body] of [
      ["/pack-purchases", { ...studio(LEARNER.hmEthan), note: secret }],
      ["/session-bookings", { ...booking(LEARNER.hmEthan, secret), status: "attended" }],
      [`/session-bookings/${SESSION_BOOKING.hmBooked}/cancel`, { by: secret }],
    ] as const) {
      const res = await send(path, body);
      expect(res.status).toBe(422);
      const text = await res.text();
      expect(text).toContain("Invalid session course field");
      expect(text).not.toContain(secret);
    }
  });
});

describe("M41 purchase and booking writes — deny", () => {
  const routes = [
    ["/pack-purchases", studio(LEARNER.hmEthan)],
    ["/session-bookings", booking(LEARNER.hmChloe, PACK_PURCHASE.hmActive)],
    [`/session-bookings/${SESSION_BOOKING.hmBooked}/cancel`, { by: "institution" }],
  ] as const;

  it("denies teachers, learners and guardians, and a tenant without M41 first", async () => {
    for (const [path, body] of routes) {
      for (const user of [USER.hmPriya, USER.hmRachel, USER.hmMei]) {
        const res = await send(path, body, { user });
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
      const off = await send(path, body, { user: USER.axMeena, tenant: TENANT.apex });
      expect(off.status).toBe(403);
      expect(await off.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
    expect(bookingRow(SESSION_BOOKING.hmBooked).status).toBe("booked");
  });

  it("denies a staff profile that ended yesterday in the institution's zone (D103)", async () => {
    vi.setSystemTime(new Date("2026-12-02T17:00:00Z"));
    expect(tenantDate(hm)).toBe("2026-12-03");
    const profile = mockDb.roleProfiles.find(
      (row) => row.tenantId === hm && row.kind === "staff" && row.personId === PERSON.hmWeiLing,
    )!;
    mockDb.roleProfiles[mockDb.roleProfiles.indexOf(profile)] = {
      ...profile,
      effectiveFrom: "2026-01-01",
      effectiveTo: "2026-12-02",
    };
    for (const [path, body] of routes) {
      expect((await send(path, body)).status).toBe(403);
    }
  });

  it("hides other tenants' rows and needs an Idempotency-Key", async () => {
    const pack = mockDb.sessionPacks.find((row) => row.id === SESSION_PACK.hmStudio)!;
    mockDb.sessionPacks.push({ ...pack, id: "spk-rv-other", tenantId: TENANT.riverside });
    const other = { ...studio(LEARNER.hmEthan), packId: "spk-rv-other" };
    expect((await send("/pack-purchases", other)).status).toBe(404);
    const row = bookingRow(SESSION_BOOKING.hmBooked);
    mockDb.sessionBookings.push({ ...row, id: "sbk-rv-other", tenantId: TENANT.riverside });
    const cancelOther = await send("/session-bookings/sbk-rv-other/cancel", { by: "institution" });
    expect(cancelOther.status).toBe(404);
    for (const [path, body] of routes) {
      expect((await send(path, body, { key: null })).status).toBe(400);
    }
    expect(bookingRow(SESSION_BOOKING.hmBooked).status).toBe("booked");
  });
});
