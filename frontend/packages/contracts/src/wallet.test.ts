import { describe, expect, it } from "vitest";
import {
  AccessTapSchema,
  AccessTapInputSchema,
  TopUpInputSchema,
  SpendingLimitInputSchema,
  WalletStatusInputSchema,
  WalletEntryInputSchema,
  CampusCardSchema,
  CampusCardIssueInputSchema,
  CampusCardReplaceInputSchema,
  SpendingLimitSchema,
  TopUpSchema,
  WalletEntrySchema,
  WalletSchema,
  WalletOpenInputSchema,
  WalletBulkOpenInputSchema,
  WalletBulkOpenResultSchema,
  type AccessTap,
  type CampusCard,
  type SpendingLimit,
  type TopUp,
  type Wallet,
  type WalletEntry,
} from "./wallet";

type Schema = { parse: (v: unknown) => unknown; safeParse: (v: unknown) => { success: boolean } };

const card: CampusCard = {
  id: "cc-1",
  tenantId: "ten-ax",
  holderKind: "learner",
  holderRefId: "rp-learner-1",
  cardNumberLast4: "0042",
  form: "virtual",
  status: "active",
  issuedOn: "2026-06-01",
  expiresOn: "2029-05-31",
  createdAt: "2026-06-01T04:00:00Z",
  updatedAt: "2026-06-01T04:00:00Z",
};

const wallet: Wallet = {
  id: "w-1",
  tenantId: "ten-ax",
  holderKind: "learner",
  holderRefId: "rp-learner-1",
  currency: "INR",
  balance: 42_000,
  status: "active",
  lowBalanceAlert: 10_000,
  updatedAt: "2026-12-18T06:00:00Z",
};

const topUpEntry: WalletEntry = {
  id: "we-1",
  tenantId: "ten-ax",
  walletId: "w-1",
  kind: "top_up",
  amount: 50_000,
  currency: "INR",
  balanceAfter: 50_000,
  sourceModule: "M56",
  sourceRefId: "tu-1",
  reversesEntryId: null,
  at: "2026-12-18T02:00:00Z",
  recordedByStaffProfileId: null,
  clientId: null,
  deviceId: null,
};

const purchase: WalletEntry = {
  ...topUpEntry,
  id: "we-2",
  kind: "purchase",
  amount: -8_000,
  balanceAfter: 42_000,
  sourceModule: "M54",
  sourceRefId: "pos-1",
  at: "2026-12-18T06:00:00Z",
  recordedByStaffProfileId: "sp-till",
  clientId: "60718293-a4b5-4cd0-91e2-5d6e7f8091a2",
  deviceId: "dev-till-1",
};

const reversal: WalletEntry = {
  ...purchase,
  id: "we-3",
  kind: "reversal",
  amount: 8_000,
  balanceAfter: 50_000,
  reversesEntryId: "we-2",
  clientId: null,
  deviceId: null,
};

const topUp: TopUp = {
  id: "tu-1",
  tenantId: "ten-ax",
  walletId: "w-1",
  amount: 50_000,
  currency: "INR",
  payerPersonId: "gdn-1",
  provider: "upi-gateway",
  providerReference: "UPI-REF-88123",
  status: "succeeded",
  walletEntryId: "we-1",
  createdAt: "2026-12-18T01:59:00Z",
  updatedAt: "2026-12-18T02:00:00Z",
};

const limit: SpendingLimit = {
  id: "sl-1",
  tenantId: "ten-ax",
  walletId: "w-1",
  setByGuardianPersonId: "gdn-1",
  dailyLimit: 10_000,
  weeklyLimit: 40_000,
  currency: "INR",
  blockedCategories: ["store"],
  updatedAt: "2026-12-01T04:00:00Z",
};

const granted: AccessTap = {
  id: "at-1",
  tenantId: "ten-ax",
  cardId: "cc-1",
  readerId: "rd-library",
  at: "2026-12-18T03:00:00Z",
  result: "granted",
  deniedReason: null,
  clientId: "718293a4-b5c6-4de1-a2f3-6e7f8091a2b3",
  deviceId: "dev-rd-1",
};

describe("wallet contracts accept the M56 records", () => {
  it.each<[string, Schema, unknown]>([
    ["a learner's virtual card", CampusCardSchema, card],
    ["an INR wallet with alert", WalletSchema, wallet],
    ["a top-up entry", WalletEntrySchema, topUpEntry],
    ["an offline canteen purchase", WalletEntrySchema, purchase],
    ["its reversal", WalletEntrySchema, reversal],
    ["a succeeded top-up", TopUpSchema, topUp],
    ["a pending top-up", TopUpSchema, { ...topUp, status: "pending", walletEntryId: null }],
    ["a guardian limit with store blocked", SpendingLimitSchema, limit],
    ["a granted tap", AccessTapSchema, granted],
    [
      "a denied tap",
      AccessTapSchema,
      { ...granted, id: "at-2", result: "denied", deniedReason: "out_of_hours" },
    ],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("wallet contracts reject unsafe records", () => {
  it.each<[string, Schema, Record<string, unknown>]>([
    ["a full card number key", CampusCardSchema, { ...card, cardNumber: "4111111111111111" }],
    ["16 digits in last 4", CampusCardSchema, { ...card, cardNumberLast4: "4111111111111111" }],
    ["expiry on the issue day", CampusCardSchema, { ...card, expiresOn: "2026-06-01" }],
    ["a negative balance", WalletSchema, { ...wallet, balance: -1 }],
    ["a positive purchase", WalletEntrySchema, { ...purchase, amount: 8_000 }],
    ["a negative top-up", WalletEntrySchema, { ...topUpEntry, amount: -50_000 }],
    ["a zero entry", WalletEntrySchema, { ...topUpEntry, kind: "adjustment", amount: 0 }],
    ["a fractional amount", WalletEntrySchema, { ...topUpEntry, amount: 10.5 }],
    ["a reversal without target", WalletEntrySchema, { ...reversal, reversesEntryId: null }],
    ["a reversal of itself", WalletEntrySchema, { ...reversal, reversesEntryId: "we-3" }],
    ["a source module without ref", WalletEntrySchema, { ...purchase, sourceRefId: null }],
    ["a succeeded top-up without entry", TopUpSchema, { ...topUp, walletEntryId: null }],
    ["a top-up above the cap", TopUpSchema, { ...topUp, amount: 10_000_001 }],
    ["daily above weekly", SpendingLimitSchema, { ...limit, dailyLimit: 50_000 }],
    [
      "duplicate blocked categories",
      SpendingLimitSchema,
      { ...limit, blockedCategories: ["store", "store"] },
    ],
    ["a denied tap without reason", AccessTapSchema, { ...granted, result: "denied" }],
    ["a granted tap with a reason", AccessTapSchema, { ...granted, deniedReason: "card_blocked" }],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

it("validates strict write inputs", () => {
  const payment = { amount: 100, currency: "INR", provider: "demo", providerReference: "ref" };
  expect(TopUpInputSchema.parse(payment)).toEqual(payment);
  expect(TopUpInputSchema.safeParse({ ...payment, cardNumber: "1234" }).success).toBe(false);
  expect(
    SpendingLimitInputSchema.safeParse({ dailyLimit: 100, weeklyLimit: 10, blockedCategories: [] })
      .success,
  ).toBe(false);
  expect(WalletStatusInputSchema.safeParse({ status: "closed" }).success).toBe(false);
  expect(
    WalletEntryInputSchema.safeParse({ kind: "refund", amount: -10, reversesEntryId: null })
      .success,
  ).toBe(false);
  expect(
    WalletEntryInputSchema.safeParse({ kind: "reversal", amount: 10, reversesEntryId: null })
      .success,
  ).toBe(false);
  const tap = {
    cardId: granted.cardId,
    readerId: granted.readerId,
    at: granted.at,
    result: granted.result,
    deniedReason: granted.deniedReason,
    clientId: granted.clientId,
    deviceId: granted.deviceId,
  };
  expect(AccessTapInputSchema.parse(tap)).toEqual(tap);
  expect(AccessTapInputSchema.safeParse({ ...tap, deviceId: null }).success).toBe(false);
});

it("accepts an M64 ticket purchase", () => {
  expect(WalletEntrySchema.parse({ ...purchase, sourceModule: "M64" }).sourceModule).toBe("M64");
});

it("accepts only last-four card issuance and replacement inputs", () => {
  const replacement = { cardNumberLast4: "0042", form: "virtual", expiresOn: null };
  const issuance = { ...replacement, holderKind: "learner", holderRefId: card.holderRefId };
  for (const [schema, input] of [
    [CampusCardIssueInputSchema, issuance],
    [CampusCardReplaceInputSchema, replacement],
  ] as const) {
    expect(schema.parse(input)).toEqual(input);
    expect(schema.safeParse({ ...input, cardNumber: "123456789" }).success).toBe(false);
    expect(schema.safeParse({ ...input, cardNumberLast4: "12345" }).success).toBe(false);
  }
});

it("validates strict wallet opening inputs and bulk results", () => {
  const single = {
    holderKind: "learner",
    holderRefId: "rp-1",
    currency: "INR",
    lowBalanceAlert: 0,
  };
  const bulk = { holderKind: "learner", currency: "INR", holderRefIds: ["rp-1", "rp-2"] };
  expect(WalletOpenInputSchema.parse(single)).toEqual(single);
  expect(WalletBulkOpenInputSchema.parse(bulk)).toEqual(bulk);
  expect(
    WalletBulkOpenResultSchema.parse({ opened: [wallet], skippedHolderRefIds: ["rp-2"] }),
  ).toEqual({
    opened: [wallet],
    skippedHolderRefIds: ["rp-2"],
  });
  expect(WalletOpenInputSchema.safeParse({ ...single, balance: 0 }).success).toBe(false);
  expect(WalletOpenInputSchema.safeParse({ ...single, currency: "inr" }).success).toBe(false);
  expect(
    WalletBulkOpenInputSchema.safeParse({ ...bulk, holderRefIds: ["rp-1", "rp-1"] }).success,
  ).toBe(false);
  expect(
    WalletBulkOpenInputSchema.safeParse({
      ...bulk,
      holderRefIds: Array.from({ length: 201 }, (_, i) => `rp-${i}`),
    }).success,
  ).toBe(false);
});
