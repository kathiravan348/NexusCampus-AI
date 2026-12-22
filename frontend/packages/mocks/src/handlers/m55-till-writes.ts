import {
  ShopSaleInputSchema,
  ShopSaleSchema,
  type ShopSaleInput,
  type Wallet,
} from "@nexus/contracts";
import { ApiFailure, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { orderResponseSchema, scopedOrders } from "./m55";
import { prepareShopStock } from "./m55-stock";
import { checkSpendingLimit } from "./m56-limits";
import { invalidWalletInput, walletInput as input } from "./m56-writes";
import { found } from "./route";
import { appendWalletEntry, prepareWalletEntry } from "./wallet-ledger";
import { appendAudit, json, newId, writeRoute } from "./write";

const MANAGE = "m55.store.manage";
const ORDER = "m55.order.create";
export interface Context {
  viewer: Viewer;
  staffId: string | null;
  raw: unknown;
  id: string;
  now: string;
}
export interface Result {
  row: { id: string };
  targetType: string;
  status: 200 | 201;
  fields: string[];
  apply: () => void;
  response?: unknown;
}
const states = new WeakMap<
  object,
  {
    replay: Map<string, Result>;
    pending: Map<string, Promise<unknown>>;
  }
>();

export function tenantRow<T extends { tenantId: string; id: string }>(
  rows: readonly T[],
  tenantId: string,
  id: string,
): T {
  return found(rows.find((row) => row.tenantId === tenantId && row.id === id));
}

export function writeM55(
  method: "post" | "patch",
  path: string,
  permissions: string[],
  action: (ctx: Context) => Result | Response,
  offline = false,
) {
  return writeRoute(
    method,
    path,
    { module: "M55", permission: null },
    async ({ viewer, request, params, url }) => {
      try {
        const permission = permissions.find((code) => viewer.permissions.has(code));
        if (!permission) throw new ApiFailure("forbidden");
        const { tenantId, personId, userId } = viewer;
        const today = tenantDate(tenantId, new Date());
        const staff = mockDb.roleProfiles.find(
          (row) =>
            row.tenantId === tenantId &&
            row.personId === personId &&
            row.kind === "staff" &&
            row.status === "active" &&
            row.effectiveFrom <= today &&
            (row.effectiveTo === null || row.effectiveTo >= today),
        );
        if ((permission !== ORDER || viewer.permissions.has(MANAGE)) && !staff)
          throw new ApiFailure("forbidden");
        const key = request.headers.get("Idempotency-Key")?.trim();
        if (!offline && !key) throw invalidWalletInput("Idempotency-Key");
        const replayKey = JSON.stringify([tenantId, userId, method, url.pathname, key]);
        const raw: unknown = await request.json().catch(() => undefined);
        let state = states.get(mockDb.shopProducts);
        if (!state) {
          state = { replay: new Map(), pending: new Map() };
          states.set(mockDb.shopProducts, state);
        }
        const { replay, pending } = state;
        const write = (pending.get(tenantId) ?? Promise.resolve()).then(async () => {
          const cached = offline ? undefined : replay.get(replayKey);
          if (cached) {
            if (cached.targetType === "shopOrder") {
              found(scopedOrders(viewer).find((row) => row.id === cached.row.id));
              return json(orderResponseSchema(viewer).parse(cached.row));
            }
            return json(cached.row);
          }
          const result = action({
            viewer,
            staffId: staff?.id ?? null,
            raw,
            id: params["id"] ?? "",
            now: new Date().toISOString(),
          });
          if (result instanceof Response) return result;
          await appendAudit(viewer, {
            module: "M55",
            action: permission,
            targetType: result.targetType,
            targetId: result.row.id,
            fields: result.fields,
          });
          result.apply();
          const response = result.response ?? result.row;
          if (!offline) replay.set(replayKey, result);
          return json(response, result.status);
        });
        const tail = write.catch(() => undefined);
        pending.set(tenantId, tail);
        try {
          return await write;
        } finally {
          if (pending.get(tenantId) === tail) pending.delete(tenantId);
        }
      } catch (error) {
        if (error instanceof Response) return error;
        throw error;
      }
    },
  );
}

export function walletPosting(
  wallet: Wallet,
  data: {
    id: string;
    amount: number;
    currency: string;
    at: string;
    staffId: string | null;
    clientId?: string;
    deviceId?: string;
  },
) {
  const entry = prepareWalletEntry(wallet, {
    id: newId("wallet-entry"),
    tenantId: wallet.tenantId,
    walletId: wallet.id,
    kind: data.amount < 0 ? "purchase" : "refund",
    amount: data.amount,
    currency: data.currency,
    sourceModule: "M55",
    sourceRefId: data.id,
    reversesEntryId: null,
    at: data.at,
    recordedByStaffProfileId: data.staffId,
    clientId: data.clientId ?? null,
    deviceId: data.deviceId ?? null,
  });
  return { entry, apply: () => appendWalletEntry(wallet, entry) };
}

function checkReturn(sale: ShopSaleInput, tenantId: string) {
  if (sale.returnsSaleId === null) return;
  const original = tenantRow(mockDb.shopSales, tenantId, sale.returnsSaleId);
  if (
    original.kind !== "sale" ||
    original.payment !== sale.payment ||
    original.currency !== sale.currency ||
    original.campusId !== sale.campusId
  )
    throw new ApiFailure("conflict");
  if (original.walletEntryId !== null) {
    const entry = tenantRow(mockDb.walletEntries, tenantId, original.walletEntryId);
    if (entry.walletId !== sale.walletId) throw new ApiFailure("conflict");
  }
  const remaining = new Map<string, number>();
  const add = (line: ShopSaleInput["lines"][number]) => {
    const key = JSON.stringify([line.variantId, line.unitPrice]);
    remaining.set(key, (remaining.get(key) ?? 0) + line.quantity);
  };
  original.lines.forEach(add);
  mockDb.shopSales
    .filter((row) => row.tenantId === tenantId && row.returnsSaleId === original.id)
    .forEach((row) => row.lines.forEach(add));
  sale.lines.forEach(add);
  if ([...remaining.values()].some((quantity) => quantity < 0)) throw new ApiFailure("conflict");
}

export const m55TillWriteHandlers = [
  writeM55(
    "post",
    "/shop-sales",
    ["m55.pos.sell"],
    (ctx) => {
      const { walletId, ...sale } = input(ShopSaleInputSchema, ctx.raw);
      const { tenantId } = ctx.viewer;
      const existing = mockDb.shopSales.find(
        (row) => row.tenantId === tenantId && row.clientId === sale.clientId,
      );
      if (existing) {
        if (existing.deviceId !== sale.deviceId) throw new ApiFailure("conflict");
        return json(input(ShopSaleSchema, existing));
      }
      if (Date.parse(sale.at) > Date.parse(ctx.now) + 300_000) throw new ApiFailure("conflict");
      tenantRow(mockDb.campuses, tenantId, sale.campusId);
      for (const line of sale.lines) {
        const variant = tenantRow(mockDb.shopVariants, tenantId, line.variantId);
        if (variant.currency !== sale.currency) throw new ApiFailure("conflict");
      }
      checkReturn({ ...sale, walletId }, tenantId);
      const id = newId("shop-sale");
      const wallet = walletId === null ? undefined : tenantRow(mockDb.wallets, tenantId, walletId);
      if (wallet && sale.kind === "sale") {
        checkSpendingLimit(wallet.id, "store", sale.total, sale.at);
      }
      const posting =
        wallet === undefined
          ? undefined
          : walletPosting(wallet, {
              id,
              amount: -sale.total,
              currency: sale.currency,
              at: sale.at,
              staffId: ctx.staffId,
              clientId: sale.clientId,
              deviceId: sale.deviceId,
            });
      const row = input(ShopSaleSchema, {
        ...sale,
        id,
        tenantId,
        recordedByStaffProfileId: ctx.staffId,
        walletEntryId: posting?.entry.id ?? null,
      });
      const stock = prepareShopStock(
        ctx,
        sale.lines,
        sale.kind === "sale" ? "issue" : "receipt",
        id,
        sale.at,
      );
      return {
        row,
        status: 201,
        targetType: "shopSale",
        fields: Object.keys(row),
        apply: () => {
          stock.apply();
          posting?.apply();
          mockDb.shopSales.push(row);
        },
      };
    },
    true,
  ),
];
