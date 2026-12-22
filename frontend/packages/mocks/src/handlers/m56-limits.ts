import { apiError, tenantDate } from "../context";
import { mockDb } from "../db";

function refuse(reason: "blocked" | "daily" | "weekly"): never {
  throw apiError(409, "conflict", [{ path: "spending_limit", message: reason }]);
}

export function checkSpendingLimit(
  walletId: string,
  category: "canteen" | "store" | "trips" | "events" | "other",
  amount: number,
  at: string,
): void {
  const wallet = mockDb.wallets.find((row) => row.id === walletId);
  if (!wallet) return;
  const limit = mockDb.spendingLimits.find(
    (row) => row.walletId === walletId && row.tenantId === wallet.tenantId,
  );
  if (!limit) return;
  if (limit.blockedCategories.includes(category)) refuse("blocked");
  if (limit.dailyLimit === null && limit.weeklyLimit === null) return;

  const day = tenantDate(wallet.tenantId, new Date(at));
  const monday = new Date(day);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const nextMonday = new Date(monday);
  nextMonday.setUTCDate(nextMonday.getUTCDate() + 7);
  const start = monday.toISOString().slice(0, 10);
  const end = nextMonday.toISOString().slice(0, 10);
  let daily = 0n;
  let weekly = 0n;
  for (const entry of mockDb.walletEntries) {
    if (
      entry.walletId !== walletId ||
      entry.tenantId !== wallet.tenantId ||
      (entry.kind !== "purchase" && entry.kind !== "refund")
    )
      continue;
    const entryDay = tenantDate(wallet.tenantId, new Date(entry.at));
    if (entryDay === day) daily -= BigInt(entry.amount);
    if (entryDay >= start && entryDay < end) weekly -= BigInt(entry.amount);
  }
  const purchase = BigInt(amount);
  if (limit.dailyLimit !== null && (daily > 0n ? daily : 0n) + purchase > BigInt(limit.dailyLimit))
    refuse("daily");
  if (
    limit.weeklyLimit !== null &&
    (weekly > 0n ? weekly : 0n) + purchase > BigInt(limit.weeklyLimit)
  )
    refuse("weekly");
}
