import {
  AccessDeniedReasonSchema,
  AccessTapSchema,
  CampusCardSchema,
  SpendingLimitSchema,
  TopUpSchema,
  TopUpStatusSchema,
  WalletEntryKindSchema,
  WalletEntrySchema,
  WalletSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { TENANT } from "./ids";
import * as IDS from "./ids-stage6-wallet";
import { GUARDIAN_LINKS, ROLE_PROFILES } from "./role-profiles";
import { INSTITUTIONS } from "./tenants";
import { CAMPUS_CARDS, WALLET_ENTRIES, WALLETS } from "./wallet";
import { ACCESS_TAPS, SPENDING_LIMITS, TOP_UPS } from "./wallet-2";

type Parser = { safeParse(value: unknown): { error?: unknown } };
type Identified = { id: string };
type FixtureSet = readonly [Parser, readonly Identified[], Record<string, string>, string];

const fixtureSets: readonly FixtureSet[] = [
  [CampusCardSchema, CAMPUS_CARDS, IDS.CAMPUS_CARD, "cc-"],
  [WalletSchema, WALLETS, IDS.WALLET, "wl-"],
  [WalletEntrySchema, WALLET_ENTRIES, IDS.WALLET_ENTRY, "we-"],
  [TopUpSchema, TOP_UPS, IDS.TOP_UP, "tu-"],
  [SpendingLimitSchema, SPENDING_LIMITS, IDS.SPENDING_LIMIT, "sl-"],
  [AccessTapSchema, ACCESS_TAPS, IDS.ACCESS_TAP, "at-"],
];

const profiles = new Map(ROLE_PROFILES.map((row) => [row.id, row]));
const wallets = new Map(WALLETS.map((row) => [row.id, row]));
const entries = new Map(WALLET_ENTRIES.map((row) => [row.id, row]));
const cards = new Map(CAMPUS_CARDS.map((row) => [row.id, row]));
const currencies = new Map<string, string>(
  INSTITUTIONS.map((row) => [row.tenantId, row.locale.currency]),
);

function isLinkedGuardian(tenantId: string, learnerPersonId: string, guardianPersonId: string) {
  return GUARDIAN_LINKS.some(
    (link) =>
      link.tenantId === tenantId &&
      link.learnerPersonId === learnerPersonId &&
      link.guardianPersonId === guardianPersonId,
  );
}

describe("Stage 6 M56 fixtures (NEX-540)", () => {
  it("parses every row and uses each stable fixture id once", () => {
    const allIds: string[] = [];
    for (const [schema, rows, ids, prefix] of fixtureSets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        expect(row.id.startsWith(prefix), row.id).toBe(true);
        allIds.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual(Object.values(ids).sort());
    }
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("gives each tenant learner and staff cards and wallets in tenant currency", () => {
    for (const tenantId of Object.values(TENANT)) {
      const ownCards = CAMPUS_CARDS.filter((row) => row.tenantId === tenantId);
      const learnerCards = ownCards.filter((row) => row.holderKind === "learner");
      expect(learnerCards.length).toBeGreaterThanOrEqual(2);
      expect(ownCards.some((row) => row.holderKind === "staff")).toBe(true);
    }
    for (const row of [...CAMPUS_CARDS, ...WALLETS]) {
      expect(profiles.get(row.holderRefId), row.id).toMatchObject({
        tenantId: row.tenantId,
        kind: row.holderKind,
      });
    }
    const holderKeys = new Set(CAMPUS_CARDS.map((row) => `${row.tenantId}/${row.holderRefId}`));
    const walletKeys = WALLETS.map((row) => `${row.tenantId}/${row.holderRefId}`);
    expect(walletKeys.sort()).toEqual([...holderKeys].sort());
    for (const wallet of WALLETS) {
      expect(wallet.currency, wallet.id).toBe(currencies.get(wallet.tenantId));
    }
    expect(new Set(CAMPUS_CARDS.map((row) => row.status))).toEqual(
      new Set(["active", "lost", "blocked", "expired"]),
    );
    expect(new Set(CAMPUS_CARDS.map((row) => row.form))).toEqual(new Set(["physical", "virtual"]));
    expect(WALLETS.filter((row) => row.status === "frozen")).toHaveLength(1);
    const closed = WALLETS.filter((row) => row.status === "closed");
    expect(closed).toHaveLength(1);
    expect(closed[0]?.balance).toBe(0);
    expect(WALLETS.some((row) => row.lowBalanceAlert !== null)).toBe(true);
  });

  it("keeps the ledger in tenant and posting order and computes balances from amounts", () => {
    for (const row of WALLET_ENTRIES) {
      expect(wallets.get(row.walletId), row.id).toMatchObject({
        tenantId: row.tenantId,
        currency: row.currency,
      });
      if (row.recordedByStaffProfileId !== null) {
        expect(profiles.get(row.recordedByStaffProfileId), row.id).toMatchObject({
          tenantId: row.tenantId,
          kind: "staff",
        });
      }
    }
    for (const wallet of WALLETS) {
      const ownEntries = WALLET_ENTRIES.filter((row) => row.walletId === wallet.id);
      expect(ownEntries.length, wallet.id).toBeGreaterThan(0);
      let previous = "";
      let balance = 0;
      for (const row of ownEntries) {
        expect(row.at >= previous && row.at <= wallet.updatedAt, row.id).toBe(true);
        previous = row.at;
        balance += row.amount;
        expect(balance, row.id).toBeGreaterThanOrEqual(0);
        expect(row.balanceAfter, row.id).toBe(balance);
      }
      expect(wallet.balance, wallet.id).toBe(balance);
    }
  });

  it("links purchases, reversals and the two sides of the staff transfer", () => {
    const kinds = new Set(WALLET_ENTRIES.map((row) => row.kind));
    expect(kinds).toEqual(new Set(WalletEntryKindSchema.options));
    const purchases = WALLET_ENTRIES.filter((row) => row.kind === "purchase");
    expect(purchases.map((row) => row.sourceRefId).sort()).toEqual(
      Object.values(IDS.WALLET_SOURCE_REF).sort(),
    );
    for (const purchase of purchases) {
      expect(purchase.amount, purchase.id).toBeLessThan(0);
      expect(purchase.sourceModule, purchase.id).toBe(
        purchase.sourceRefId?.startsWith("pos-") ? "M54" : "M55",
      );
    }
    const reversals = WALLET_ENTRIES.filter((row) => row.kind === "reversal");
    const reversesPurchase = reversals.some(
      (row) => entries.get(row.reversesEntryId ?? "")?.kind === "purchase",
    );
    expect(reversesPurchase).toBe(true);
    for (const row of reversals) {
      const original = entries.get(row.reversesEntryId ?? "");
      expect(original, row.id).toMatchObject({
        walletId: row.walletId,
        amount: -row.amount,
      });
      expect(row.at > (original?.at ?? row.at), row.id).toBe(true);
    }
    const out = WALLET_ENTRIES.filter((row) => row.kind === "transfer_out");
    const incoming = WALLET_ENTRIES.filter((row) => row.kind === "transfer_in");
    expect(out).toHaveLength(1);
    expect(incoming).toHaveLength(1);
    const [debit] = out;
    const [credit] = incoming;
    expect(credit).toMatchObject({
      tenantId: debit?.tenantId,
      currency: debit?.currency,
      amount: -(debit?.amount ?? 0),
      sourceRefId: debit?.sourceRefId,
      at: debit?.at,
    });
    expect(credit?.walletId).not.toBe(debit?.walletId);
    for (const row of [...out, ...incoming]) {
      expect(wallets.get(row.walletId)?.holderKind).toBe("staff");
    }
    for (const row of WALLET_ENTRIES.filter((entry) => entry.kind === "adjustment")) {
      expect(row.recordedByStaffProfileId, row.id).not.toBeNull();
    }
  });

  it("pairs online top-ups with the correct wallet, payer and refund reversal", () => {
    expect(TOP_UPS.map((row) => row.status).sort()).toEqual([...TopUpStatusSchema.options].sort());
    for (const row of TOP_UPS) {
      const wallet = wallets.get(row.walletId);
      expect(wallet, row.id).toMatchObject({ tenantId: row.tenantId, currency: row.currency });
      const holder = profiles.get(wallet?.holderRefId ?? "");
      if (wallet?.holderKind === "staff") {
        expect(row.payerPersonId, row.id).toBe(holder?.personId);
      } else {
        const linked = isLinkedGuardian(row.tenantId, holder?.personId ?? "", row.payerPersonId);
        expect(linked, row.id).toBe(true);
      }
      if (row.walletEntryId !== null) {
        expect(entries.get(row.walletEntryId), row.id).toMatchObject({
          walletId: row.walletId,
          kind: "top_up",
          amount: row.amount,
          recordedByStaffProfileId: null,
        });
      }
      if (row.status === "refunded") {
        expect(WALLET_ENTRIES, row.id).toContainEqual(
          expect.objectContaining({
            kind: "reversal",
            walletId: row.walletId,
            reversesEntryId: row.walletEntryId,
            amount: -row.amount,
          }),
        );
      }
      expect(row.provider, row.id).toBe("demo-pay");
      expect(row.providerReference, row.id).toMatch(/^dp_[a-z]+(?:-[a-z]+)+$/);
    }
  });

  it("links each spending limit to a guardian of the learner who holds the wallet", () => {
    expect(SPENDING_LIMITS.some((row) => row.blockedCategories.length > 0)).toBe(true);
    const weeklyOnly = SPENDING_LIMITS.some(
      (row) => row.dailyLimit === null && row.weeklyLimit !== null,
    );
    expect(weeklyOnly).toBe(true);
    for (const row of SPENDING_LIMITS) {
      const wallet = wallets.get(row.walletId);
      expect(wallet, row.id).toMatchObject({
        tenantId: row.tenantId,
        currency: row.currency,
        holderKind: "learner",
      });
      const holder = profiles.get(wallet?.holderRefId ?? "");
      const linked = isLinkedGuardian(
        row.tenantId,
        holder?.personId ?? "",
        row.setByGuardianPersonId,
      );
      expect(linked, row.id).toBe(true);
      if (row.dailyLimit !== null && row.weeklyLimit !== null) {
        expect(row.dailyLimit, row.id).toBeLessThanOrEqual(row.weeklyLimit);
      }
    }
  });

  it("keeps offline POS sales and taps deduplicable and denies lost or blocked cards", () => {
    expect(new Set(ACCESS_TAPS.flatMap((row) => row.deniedReason ?? []))).toEqual(
      new Set(AccessDeniedReasonSchema.options),
    );
    expect(ACCESS_TAPS.some((row) => row.result === "granted")).toBe(true);
    const clientIds = ACCESS_TAPS.map((row) => row.clientId);
    let offlineSales = 0;
    for (const row of WALLET_ENTRIES) {
      if (row.clientId === null) {
        expect(row.deviceId, row.id).toBeNull();
      } else {
        expect(row, row.id).toMatchObject({ kind: "purchase", sourceModule: "M54" });
        expect(row.deviceId, row.id).toBeTruthy();
        clientIds.push(row.clientId);
        offlineSales += 1;
      }
    }
    expect(offlineSales).toBeGreaterThan(1);
    expect(new Set(clientIds).size).toBe(clientIds.length);
    for (const tap of ACCESS_TAPS) {
      expect(tap.readerId, tap.id).toMatch(/^rdr-/);
      expect(tap.deviceId, tap.id).toBeTruthy();
      expect(cards.get(tap.cardId)?.tenantId, tap.id).toBe(tap.tenantId);
    }
    const blockedCards = CAMPUS_CARDS.filter(
      (row) => row.status === "blocked" || row.status === "lost",
    );
    for (const card of blockedCards) {
      const laterTaps = ACCESS_TAPS.filter(
        (tap) => tap.cardId === card.id && tap.at > card.updatedAt,
      );
      expect(laterTaps.length, card.id).toBeGreaterThan(0);
      for (const tap of laterTaps) {
        expect(tap, tap.id).toMatchObject({ result: "denied", deniedReason: "card_blocked" });
      }
    }
  });

  it("contains no long digit strings, phone numbers or email addresses", () => {
    const text = JSON.stringify(fixtureSets.map(([, rows]) => rows));
    expect(text).not.toMatch(/\d{8,}/);
    expect(text).not.toMatch(/\+\d[\d ()-]{5,}\d/);
    expect(text).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
  });
});
