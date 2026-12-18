import { afterEach, expect, it } from "vitest";
import { mockDb, resetMockDb } from "../db";
import { appendWalletEntry } from "./wallet-ledger";

afterEach(resetMockDb);

it("appends a posting and keeps old entries intact", () => {
  const wallet = mockDb.wallets.find((row) => row.status === "active")!;
  const old = structuredClone(mockDb.walletEntries);
  const balance = wallet.balance;
  const entry = {
    id: "test-entry",
    tenantId: wallet.tenantId,
    walletId: wallet.id,
    kind: "adjustment" as const,
    currency: wallet.currency,
    amount: 12,
    sourceModule: null,
    sourceRefId: null,
    reversesEntryId: null,
    at: new Date().toISOString(),
    recordedByStaffProfileId: null,
    clientId: null,
    deviceId: null,
  };
  expect(appendWalletEntry(wallet, entry).balanceAfter).toBe(balance + 12);
  expect(wallet.balance).toBe(balance + 12);
  expect(mockDb.walletEntries.slice(0, old.length)).toEqual(old);
  expect(() => appendWalletEntry(wallet, { ...entry, amount: -wallet.balance - 1 })).toThrow();
  expect(mockDb.walletEntries).toHaveLength(old.length + 1);
});
