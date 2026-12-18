import { WalletEntrySchema, type Wallet, type WalletEntry } from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";

type Entry = Omit<WalletEntry, "balanceAfter">;

/** Validate a posting before committing its audit event. */
export function prepareWalletEntry(wallet: Wallet, entry: Entry): WalletEntry {
  const balanceAfter = wallet.balance + entry.amount;
  if (
    entry.currency !== wallet.currency ||
    entry.walletId !== wallet.id ||
    entry.tenantId !== wallet.tenantId ||
    balanceAfter < 0 ||
    (wallet.status !== "active" && (entry.amount < 0 || entry.kind === "top_up"))
  ) {
    throw new ApiFailure("conflict");
  }
  const parsed = WalletEntrySchema.safeParse({ ...entry, balanceAfter });
  if (!parsed.success) throw new ApiFailure("conflict");
  return parsed.data;
}

export function appendWalletEntry(wallet: Wallet, entry: Entry): WalletEntry {
  const row = prepareWalletEntry(wallet, entry);
  mockDb.walletEntries.push(row);
  wallet.balance = row.balanceAfter;
  wallet.updatedAt = row.at;
  return row;
}
