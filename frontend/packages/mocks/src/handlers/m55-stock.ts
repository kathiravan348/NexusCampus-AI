import { StockMovementSchema } from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { found } from "./route";
import { prepareStockMovements } from "./m57";
import type { Context } from "./m55-till-writes";

export function prepareShopStock(
  ctx: Context,
  lines: readonly { variantId: string; quantity: number }[],
  kind: "issue" | "receipt",
  sourceId: string,
  at: string,
) {
  const { tenantId } = ctx.viewer;
  const totals = new Map<string, { storeId: string; stockItemId: string; quantity: number }>();
  for (const line of lines) {
    const variant = found(
      mockDb.shopVariants.find((row) => row.tenantId === tenantId && row.id === line.variantId),
    );
    if (variant.stockStoreId === null || variant.stockItemId === null) continue;
    const key = JSON.stringify([variant.stockStoreId, variant.stockItemId]);
    const quantity = (totals.get(key)?.quantity ?? 0) + Math.abs(line.quantity);
    if (!Number.isSafeInteger(quantity)) throw new ApiFailure("conflict");
    totals.set(key, { storeId: variant.stockStoreId, stockItemId: variant.stockItemId, quantity });
  }
  if (totals.size > 0 && ctx.staffId === null) throw new ApiFailure("forbidden");
  const movements = [...totals.values()].map((total) =>
    StockMovementSchema.parse({
      ...total,
      id: crypto.randomUUID(),
      clientId: crypto.randomUUID(),
      tenantId,
      kind,
      reason: sourceId,
      counterpartStoreId: null,
      issuedToStaffProfileId: null,
      recordedByStaffProfileId: ctx.staffId,
      occurredAt: Date.parse(at) > Date.parse(ctx.now) ? ctx.now : at,
      createdAt: ctx.now,
    }),
  );
  return prepareStockMovements(movements);
}
