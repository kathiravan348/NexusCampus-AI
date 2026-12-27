import {
  IdSchema,
  TripRefundRunSchema,
  TripRefundSchema,
  pageSchema,
  type TripPayment,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { input, tenantRow } from "./m53-writes";
import { familyTripIds, managedTripIds, scopedTrip } from "./m66";
import { MANAGE, writeM66, type Context, type RunResult } from "./m66-writes";
import { get, list, newest, sorted } from "./route";
import { appendWalletEntry, prepareWalletEntry } from "./wallet-ledger";
import { newId } from "./write";

function refundOf(ctx: Context, payment: TripPayment) {
  const paid = tenantRow(mockDb.walletEntries, ctx.tenantId, payment.walletEntryId ?? "");
  const wallet = tenantRow(mockDb.wallets, ctx.tenantId, paid.walletId);
  const id = newId("trip-refund");
  const entry = prepareWalletEntry(wallet, {
    id: newId("wallet-entry"),
    tenantId: ctx.tenantId,
    walletId: wallet.id,
    kind: "refund",
    amount: payment.amount,
    currency: payment.currency,
    sourceModule: "M66",
    sourceRefId: id,
    reversesEntryId: null,
    at: ctx.now,
    recordedByStaffProfileId: ctx.staffId ?? null,
    clientId: null,
    deviceId: null,
  });
  const row = input(TripRefundSchema, {
    id,
    tenantId: ctx.tenantId,
    tripId: payment.tripId,
    tripPaymentId: payment.id,
    learnerId: payment.learnerId,
    amount: payment.amount,
    currency: payment.currency,
    walletEntryId: entry.id,
    recordedByStaffProfileId: ctx.staffId,
    at: ctx.now,
  });
  return { wallet, entry, row };
}

/** Credit every wallet payment that has no refund yet; a second run adds nothing. */
function refundTrip(ctx: Context): RunResult {
  const trip = tenantRow(mockDb.trips, ctx.tenantId, ctx.id);
  if (trip.status !== "cancelled") throw new ApiFailure("conflict");
  const refunds = mockDb.tripRefunds.filter(
    (row) => row.tenantId === ctx.tenantId && row.tripId === trip.id,
  );
  const payments = mockDb.tripPayments.filter(
    (row) => row.tenantId === ctx.tenantId && row.tripId === trip.id,
  );
  const added = payments
    .filter(
      (row) => row.method === "wallet" && !refunds.some((old) => old.tripPaymentId === row.id),
    )
    .map((payment) => refundOf(ctx, payment));
  return {
    body: input(TripRefundRunSchema, {
      tripId: trip.id,
      refunds: [...refunds, ...added.map(({ row }) => row)],
      otherPaymentCount: payments.filter((row) => row.method === "online").length,
    }),
    audits: added.map(({ row }) => ({
      targetType: "tripRefund",
      targetId: row.id,
      fields: Object.keys(row),
    })),
    apply: () => {
      for (const { wallet, entry, row } of added) {
        appendWalletEntry(wallet, entry);
        mockDb.tripRefunds.push(row);
      }
    },
  };
}

export const m66RefundHandlers = [
  writeM66("post", "/trips/:id/refunds", MANAGE, refundTrip),
  get("/trip-refunds", { module: "M66", permission: "m66.trips.read" }, (ctx) => {
    const { viewer } = ctx;
    const tripId = ctx.url.searchParams.get("tripId")?.trim() ?? null;
    if (tripId !== null) {
      if (!IdSchema.safeParse(tripId).success)
        throw new ApiFailure("invalid_request", [
          { path: "tripId", message: "Invalid filter value" },
        ]);
      scopedTrip(viewer, tripId);
    }
    const managed = managedTripIds(viewer);
    const family = familyTripIds(viewer);
    const own = ownLearnerIds(viewer);
    const rows = ofTenant(mockDb.tripRefunds, viewer.tenantId).filter(
      (row) =>
        (tripId === null || row.tripId === tripId) &&
        (managed.has(row.tripId) || (family.has(row.tripId) && own.has(row.learnerId))),
    );
    return list(
      ctx,
      sorted(
        rows,
        newest((row) => row.at),
      ),
      pageSchema(TripRefundSchema),
    );
  }),
];
