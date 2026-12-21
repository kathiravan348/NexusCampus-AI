import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { WALLET, WALLET_ENTRY } from "../fixtures/ids-stage6-wallet";
import { server } from "../node";

const path = `/wallets/${WALLET.rvOliver}`;
const input = { amount: 1234, currency: "GBP", provider: "demo", providerReference: "private-ref" };
function send(
  suffix: string,
  body: unknown,
  user: string = USER.rvGrace,
  method = "POST",
  key = crypto.randomUUID(),
) {
  return fetch(`http://localhost/api/v1${suffix}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user,
      "Idempotency-Key": key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("wallet writes", () => {
  it("opens wallets once, skips existing holders and validates the entire batch", async () => {
    const existing = mockDb.wallets.find((row) => row.id === WALLET.rvOliver)!;
    const profile = mockDb.roleProfiles.find((row) => row.id === existing.holderRefId)!;
    mockDb.roleProfiles.push(
      { ...profile, id: "new-learner" },
      { ...profile, id: "another-learner" },
      { ...profile, id: "inactive-learner", status: "inactive" },
    );
    const admin = USER.rvHelen;
    const body = {
      holderKind: "learner",
      holderRefId: "new-learner",
      currency: existing.currency,
      lowBalanceAlert: 10,
    };
    const key = crypto.randomUUID();
    const count = mockDb.wallets.length;
    const audits = mockDb.auditEvents.length;
    expect((await send("/wallets", body, USER.rvGrace)).status).toBe(403);
    expect(
      (await send("/wallets", { ...body, holderRefId: "inactive-learner" }, admin)).status,
    ).toBe(422);
    expect((await send("/wallets", { ...body, holderKind: "staff" }, admin)).status).toBe(422);
    expect((await send("/wallets", { ...body, balance: 0 }, admin)).status).toBe(422);
    const opened = await send("/wallets", body, admin, "POST", key);
    expect(opened.status).toBe(201);
    expect(await opened.json()).toMatchObject({
      balance: 0,
      status: "active",
      lowBalanceAlert: 10,
    });
    expect((await send("/wallets", body, admin, "POST", key)).status).toBe(200);
    expect((await send("/wallets", body, admin)).status).toBe(409);
    const batch = {
      holderKind: "learner",
      currency: existing.currency,
      holderRefIds: ["another-learner", "unknown"],
    };
    expect((await send("/wallets/bulk-open", batch, admin)).status).toBe(422);
    expect(mockDb.wallets).toHaveLength(count + 1);
    const result = await send(
      "/wallets/bulk-open",
      { ...batch, holderRefIds: [existing.holderRefId, "another-learner"] },
      admin,
    );
    expect(result.status).toBe(201);
    expect(await result.json()).toMatchObject({
      opened: [{ holderRefId: "another-learner", balance: 0, lowBalanceAlert: null }],
      skippedHolderRefIds: [existing.holderRefId],
    });
    expect(mockDb.wallets).toHaveLength(count + 2);
    expect(mockDb.auditEvents).toHaveLength(audits + 2);
    const skipped = await send(
      "/wallets/bulk-open",
      { ...batch, holderRefIds: ["new-learner", "another-learner"] },
      admin,
    );
    expect(skipped.status).toBe(201);
    expect(await skipped.json()).toEqual({
      opened: [],
      skippedHolderRefIds: ["new-learner", "another-learner"],
    });
    expect(mockDb.auditEvents).toHaveLength(audits + 2);
  });

  it("posts a guardian top-up once, checks scope and audits fields", async () => {
    const wallet = mockDb.wallets.find((row) => row.id === WALLET.rvOliver)!;
    const balance = wallet.balance;
    const count = mockDb.walletEntries.length;
    const audit = mockDb.auditEvents.length;
    const body = { ...input, currency: wallet.currency };
    const key = crypto.randomUUID();
    expect((await send(`${path}/top-ups`, body, USER.rvGrace, "POST", key)).status).toBe(201);
    expect((await send(`${path}/top-ups`, body, USER.rvGrace, "POST", key)).status).toBe(200);
    expect(wallet.balance).toBe(balance + body.amount);
    expect(mockDb.walletEntries).toHaveLength(count + 1);
    expect(mockDb.auditEvents).toHaveLength(audit + 1);
    const event = mockDb.auditEvents[audit];
    expect(event?.action).toBe("m56.wallet.topup");
    expect(event?.changes).toContainEqual({ field: "amount", sensitive: false });
    expect(JSON.stringify(event)).not.toContain(body.providerReference);
    const profile = mockDb.roleProfiles.find((row) => row.id === wallet.holderRefId)!;
    mockDb.roleProfiles.push({ ...profile, id: "other-learner-profile", personId: "other-person" });
    mockDb.wallets.push({
      ...wallet,
      id: "other-child-wallet",
      holderRefId: "other-learner-profile",
    });
    expect((await send("/wallets/other-child-wallet/top-ups", body)).status).toBe(404);
    const error = await send(`/wallets/${WALLET.lsKavya}/top-ups`, body);
    expect(error.status).toBe(404);
    expect(await error.text()).not.toContain(body.providerReference);
    expect((await send(`${path}/top-ups`, body, USER.rvOliver)).status).toBe(403);
  });

  it("sets a limit and denies learner writes", async () => {
    const body = { dailyLimit: 100, weeklyLimit: 500, blockedCategories: ["store"] };
    expect((await send(`${path}/spending-limit`, body, USER.rvGrace, "PUT")).status).toBe(200);
    expect(
      (await send(`/wallets/${WALLET.rvHelen}/spending-limit`, body, USER.rvHelen, "PUT")).status,
    ).toBe(403);
    expect((await send(`${path}/spending-limit`, body, USER.rvOliver, "PUT")).status).toBe(403);
    expect(
      (
        await send(
          `${path}/entries`,
          { kind: "refund", amount: 100, reversesEntryId: null },
          USER.rvOliver,
        )
      ).status,
    ).toBe(403);
  });

  it("denies an unentitled tenant and hides invalid payment details", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const wallet = mockDb.wallets.find((row) => row.id === WALLET.rvOliver)!;
      const body = { ...input, currency: wallet.currency, amount: 987654321 };
      const invalid = await send(`${path}/top-ups`, body);
      expect(invalid.status).toBe(422);
      const message = await invalid.text();
      expect(message).not.toContain(body.providerReference);
      expect(message).not.toContain(String(body.amount));
      mockDb.entitlements = mockDb.entitlements.filter(
        (row) => !(row.tenantId === TENANT.riverside && row.moduleId === "M56"),
      );
      expect((await send(`${path}/top-ups`, body)).status).toBe(403);
      expect(JSON.stringify([log.mock.calls, warn.mock.calls, error.mock.calls])).not.toContain(
        body.providerReference,
      );
      expect(JSON.stringify([log.mock.calls, warn.mock.calls, error.mock.calls])).not.toContain(
        String(body.amount),
      );
    } finally {
      log.mockRestore();
      warn.mockRestore();
      error.mockRestore();
    }
  });

  it("freezes and appends credits and reversals without editing history", async () => {
    const wallet = mockDb.wallets.find((row) => row.id === WALLET.rvOliver)!;
    const old = structuredClone(mockDb.walletEntries);
    const purchase = old.find((row) => row.id === WALLET_ENTRY.rvStore)!;
    const admin = USER.rvHelen;
    expect((await send(path, { status: "frozen" }, admin, "PATCH")).status).toBe(200);
    expect((await send(`${path}/top-ups`, { ...input, currency: wallet.currency })).status).toBe(
      409,
    );
    expect(
      (await send(`${path}/entries`, { kind: "refund", amount: 100, reversesEntryId: null }, admin))
        .status,
    ).toBe(201);
    const reversal = { kind: "reversal", amount: -purchase.amount, reversesEntryId: purchase.id };
    expect((await send(`${path}/entries`, reversal, admin)).status).toBe(201);
    expect((await send(`${path}/entries`, reversal, admin)).status).toBe(409);
    expect(mockDb.walletEntries.slice(0, old.length)).toEqual(old);
    expect((await send(path, { status: "active" }, admin, "PATCH")).status).toBe(200);
    expect(
      (
        await send(
          `${path}/entries`,
          { kind: "adjustment", amount: -wallet.balance - 1, reversesEntryId: null },
          admin,
        )
      ).status,
    ).toBe(409);
  });
});
