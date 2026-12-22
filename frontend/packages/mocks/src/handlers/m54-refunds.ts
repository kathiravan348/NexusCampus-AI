import {
  IdSchema,
  PosSaleRefundInputSchema,
  PosSaleRefundSchema,
  pageSchema,
  type PosSale,
  type PosSaleLine,
  type PosSaleRefundInput,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate } from "../context";
import { mockDb } from "../db";
import { input, tenantRow, writeM54 } from "./m54-writes";
import { get, list } from "./route";
import { appendWalletEntry, prepareWalletEntry } from "./wallet-ledger";
import { newId } from "./write";

const MANAGE = "m54.menu.manage";
const pair = (line: PosSaleLine) => JSON.stringify([line.itemId, line.unitPrice]);

/** What this refund gives back, checked against the sale and its earlier refunds. */
function refundLines(sale: PosSale, body: PosSaleRefundInput, now: string): PosSaleLine[] {
  const earlier = mockDb.posSaleRefunds.filter(
    (row) => row.tenantId === sale.tenantId && row.saleId === sale.id,
  );
  if (body.kind === "void") {
    const day = (at: string) => tenantDate(sale.tenantId, new Date(at));
    if (earlier.length > 0 || day(sale.at) !== day(now)) throw new ApiFailure("conflict");
    return sale.lines;
  }
  if (sale.payment === "meal_plan" || earlier.some((row) => row.kind === "void"))
    throw new ApiFailure("conflict");
  const remaining = new Map<string, number>();
  const add = (line: PosSaleLine, sign: 1 | -1) =>
    remaining.set(pair(line), (remaining.get(pair(line)) ?? 0) + sign * line.quantity);
  sale.lines.forEach((line) => add(line, 1));
  earlier.flatMap((row) => row.lines).forEach((line) => add(line, -1));
  if (body.lines.some((line) => line.quantity > (remaining.get(pair(line)) ?? 0)))
    throw new ApiFailure("conflict");
  return body.lines;
}

/** Credit the wallet that paid, found through the sale's own entry and never through the request. */
function credit(sale: PosSale, total: number, id: string, staffId: string, at: string) {
  if (sale.walletEntryId === null || total === 0) return null;
  const paid = tenantRow(mockDb.walletEntries, sale.tenantId, sale.walletEntryId);
  const wallet = tenantRow(mockDb.wallets, sale.tenantId, paid.walletId);
  const entry = prepareWalletEntry(wallet, {
    id: newId("wallet-entry"),
    tenantId: sale.tenantId,
    walletId: wallet.id,
    kind: "refund",
    amount: total,
    currency: sale.currency,
    sourceModule: "M54",
    sourceRefId: id,
    reversesEntryId: null,
    at,
    recordedByStaffProfileId: staffId,
    clientId: null,
    deviceId: null,
  });
  return { wallet, entry };
}

export const m54RefundHandlers = [
  writeM54("post", "/pos-sales/:id/refunds", MANAGE, (ctx) => {
    const { tenantId, staffId, now } = ctx;
    const sale = tenantRow(mockDb.posSales, tenantId, ctx.id);
    const body = input(PosSaleRefundInputSchema, ctx.raw);
    const lines = refundLines(sale, body, now);
    const total = lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
    const id = newId("pos-sale-refund");
    const posting = credit(sale, total, id, staffId, now);
    const row = input(PosSaleRefundSchema, {
      id,
      tenantId,
      saleId: sale.id,
      kind: body.kind,
      lines,
      total,
      currency: sale.currency,
      reason: body.reason,
      walletEntryId: posting?.entry.id ?? null,
      recordedByStaffProfileId: staffId,
      at: now,
    });
    return {
      row,
      status: 201,
      targetType: "posSaleRefund",
      fields: Object.keys(row),
      apply: () => {
        if (posting) appendWalletEntry(posting.wallet, posting.entry);
        mockDb.posSaleRefunds.push(row);
      },
    };
  }),
  get("/pos-sale-refunds", { module: "M54", permission: MANAGE }, (ctx) => {
    const saleId = ctx.url.searchParams.get("saleId")?.trim() ?? null;
    if (saleId !== null && !IdSchema.safeParse(saleId).success)
      throw new ApiFailure("invalid_request", [
        { path: "saleId", message: "Invalid filter value" },
      ]);
    const rows = ofTenant(mockDb.posSaleRefunds, ctx.viewer.tenantId)
      .filter((row) => saleId === null || row.saleId === saleId)
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return list(ctx, rows, pageSchema(PosSaleRefundSchema));
  }),
];
