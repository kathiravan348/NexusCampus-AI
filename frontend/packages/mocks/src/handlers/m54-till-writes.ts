import {
  PosSaleInputSchema,
  PosSaleSchema,
  type PosSaleInput,
  type Wallet,
} from "@nexus/contracts";
import { ApiFailure, tenantDate } from "../context";
import { mockDb } from "../db";
import { found } from "./route";
import { allergyMatch, input, tenantRow, writeM54 } from "./m54-writes";
import { appendWalletEntry, prepareWalletEntry } from "./wallet-ledger";
import { json, newId } from "./write";

function checkLimit(wallet: Wallet, sale: PosSaleInput) {
  const limit = mockDb.spendingLimits.find(
    (row) => row.tenantId === wallet.tenantId && row.walletId === wallet.id,
  );
  if (!limit) return;
  const day = tenantDate(wallet.tenantId, new Date(sale.at));
  const monday = new Date(day + "T00:00:00Z");
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const start = monday.toISOString().slice(0, 10);
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  const end = sunday.toISOString().slice(0, 10);
  let daily = sale.total;
  let weekly = sale.total;
  for (const entry of mockDb.walletEntries) {
    if (
      entry.tenantId !== wallet.tenantId ||
      entry.walletId !== wallet.id ||
      entry.kind !== "purchase"
    )
      continue;
    const date = tenantDate(wallet.tenantId, new Date(entry.at));
    if (date === day) daily -= entry.amount;
    if (date >= start && date <= end) weekly -= entry.amount;
  }
  if (
    limit.blockedCategories.includes("canteen") ||
    (limit.dailyLimit !== null && daily > limit.dailyLimit) ||
    (limit.weeklyLimit !== null && weekly > limit.weeklyLimit)
  ) {
    throw new ApiFailure("conflict");
  }
}

function walletPosting(tenantId: string, sale: PosSaleInput, id: string, staffId: string) {
  const wallet = found(
    mockDb.wallets.find(
      (row) =>
        row.tenantId === tenantId &&
        row.holderKind === sale.buyerKind &&
        row.holderRefId === sale.buyerRefId &&
        row.currency === sale.currency,
    ),
  );
  checkLimit(wallet, sale);
  const entry = prepareWalletEntry(wallet, {
    id: newId("wallet-entry"),
    tenantId,
    walletId: wallet.id,
    kind: "purchase",
    amount: -sale.total,
    currency: sale.currency,
    sourceModule: "M54",
    sourceRefId: id,
    reversesEntryId: null,
    at: sale.at,
    recordedByStaffProfileId: staffId,
    clientId: sale.clientId,
    deviceId: sale.deviceId,
  });
  return { wallet, entry };
}

export const m54TillWriteHandlers = [
  writeM54(
    "post",
    "/pos-sales",
    "m54.pos.sell",
    (ctx) => {
      const { overrideReason, ...sale } = input(PosSaleInputSchema, ctx.raw);
      const { tenantId, staffId } = ctx;
      const existing = mockDb.posSales.find(
        (row) => row.tenantId === tenantId && row.clientId === sale.clientId,
      );
      if (existing) {
        if (existing.deviceId !== sale.deviceId) throw new ApiFailure("conflict");
        return json(input(PosSaleSchema, existing));
      }
      tenantRow(mockDb.campuses, tenantId, sale.campusId);
      const items = sale.lines.map((line) => tenantRow(mockDb.menuItems, tenantId, line.itemId));
      const profile =
        sale.buyerRefId === null ? null : tenantRow(mockDb.roleProfiles, tenantId, sale.buyerRefId);
      if (profile && profile.kind !== sale.buyerKind) throw new ApiFailure("not_found");
      const learner =
        profile?.kind === "learner"
          ? found(
              mockDb.learners.find(
                (row) => row.tenantId === tenantId && row.personId === profile.personId,
              ),
            )
          : null;
      const matched = learner !== null && allergyMatch(tenantId, learner.id, items);
      if (matched && overrideReason === null) {
        throw new ApiFailure("conflict", [{ path: "allergy_check", message: "Override required" }]);
      }
      if (sale.payment === "meal_plan") {
        const date = tenantDate(tenantId, new Date(sale.at));
        if (
          !learner ||
          !mockDb.mealPlans.some(
            (row) =>
              row.tenantId === tenantId &&
              row.learnerId === learner.id &&
              row.status === "active" &&
              row.startsOn <= date &&
              row.endsOn >= date,
          )
        )
          throw new ApiFailure("conflict");
      }
      const id = newId("pos-sale");
      if (sale.payment === "wallet" && !profile) throw new ApiFailure("conflict");
      const posting =
        sale.payment === "wallet"
          ? walletPosting(tenantId, { ...sale, overrideReason }, id, staffId)
          : null;
      const row = input(PosSaleSchema, {
        ...sale,
        id,
        tenantId,
        recordedByStaffProfileId: staffId,
        walletEntryId: posting?.entry.id ?? null,
        allergyOverride: matched ? { reason: overrideReason, byStaffProfileId: staffId } : null,
      });
      return {
        row,
        status: 201,
        targetType: "posSale",
        fields: Object.keys(row),
        override: matched,
        apply: () => {
          if (posting) appendWalletEntry(posting.wallet, posting.entry);
          mockDb.posSales.push(row);
        },
      };
    },
    true,
  ),
];
