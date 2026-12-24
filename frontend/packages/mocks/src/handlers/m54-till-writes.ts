import {
  PosSaleInputSchema,
  PosSaleSchema,
  type Learner,
  type PosSaleInput,
} from "@nexus/contracts";
import { ApiFailure, tenantDate } from "../context";
import { mockDb } from "../db";
import { checkSpendingLimit } from "./m56-limits";
import { found } from "./route";
import { allergyMatches, input, tenantRow, writeM54 } from "./m54-writes";
import { appendWalletEntry, prepareWalletEntry } from "./wallet-ledger";
import { json, newId } from "./write";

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
  checkSpendingLimit(wallet.id, "canteen", sale.total, sale.at);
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

/** The buyer's own placed pre-order on this campus, or null when the sale names none. */
function placedOrder(
  tenantId: string,
  orderId: string | null | undefined,
  campusId: string,
  learner: Learner | null,
) {
  if (orderId == null) return null;
  const order = tenantRow(mockDb.preOrders, tenantId, orderId);
  if (order.learnerId !== learner?.id) throw new ApiFailure("not_found");
  const menu = tenantRow(mockDb.dailyMenus, tenantId, order.dailyMenuId);
  if (order.status !== "placed" || menu.campusId !== campusId) throw new ApiFailure("conflict");
  return order;
}

export const m54TillWriteHandlers = [
  writeM54(
    "post",
    "/pos-sales",
    "m54.pos.sell",
    (ctx) => {
      const body = input(PosSaleInputSchema, ctx.raw);
      const { overrideReason, preOrderId, ...sale } = body;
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
      const matches = learner === null ? [] : allergyMatches(tenantId, learner.id, items);
      if (matches.some(({ severity }) => severity !== "mild" && severity !== "moderate")) {
        throw new ApiFailure("conflict", [{ path: "allergy_block", message: "Not allowed" }]);
      }
      const matched = matches.length > 0;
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
      const order = placedOrder(tenantId, preOrderId, sale.campusId, learner);
      const id = newId("pos-sale");
      if (sale.payment === "wallet" && !profile) throw new ApiFailure("conflict");
      const posting = sale.payment === "wallet" ? walletPosting(tenantId, body, id, staffId) : null;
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
        also: order
          ? [{ targetType: "preOrder", targetId: order.id, fields: ["status", "updatedAt"] }]
          : [],
        apply: () => {
          if (posting) appendWalletEntry(posting.wallet, posting.entry);
          mockDb.posSales.push(row);
          if (order) Object.assign(order, { status: "collected", updatedAt: ctx.now });
        },
      };
    },
    true,
  ),
];
