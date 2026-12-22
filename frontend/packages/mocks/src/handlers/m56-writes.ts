import {
  SpendingLimitInputSchema,
  SpendingLimitSchema,
  TopUpInputSchema,
  TopUpSchema,
  WalletEntryInputSchema,
  WalletBulkOpenInputSchema,
  WalletOpenInputSchema,
  WalletStatusInputSchema,
  WalletSchema,
  type WalletBulkOpenResult,
  type Wallet,
} from "@nexus/contracts";
import type { ZodType } from "zod";
import { ApiFailure, apiError, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { heldInScope } from "./m56";
import { found } from "./route";
import { appendAudit, json, newId, writeRoute } from "./write";
import { appendWalletEntry, prepareWalletEntry } from "./wallet-ledger";

export const MANAGE = "m56.wallet.manage";
export const READ = "m56.wallet.read";
const TOPUP = "m56.wallet.topup";
const LIMIT = "m56.limit.set";

interface WriteContext {
  viewer: Viewer;
  staffProfileId: string | null;
  now: Date;
  raw: unknown;
  id: string | undefined;
}

interface WriteResult {
  status: 200 | 201;
  row: { id: string } | WalletBulkOpenResult;
  targetType: string;
  fields: readonly string[];
  apply: () => void;
}

const states = new WeakMap<
  object,
  {
    rows: Map<string, WriteResult["row"]>;
    pending: Map<string, Promise<unknown>>;
  }
>();

export function invalidWalletInput(...paths: string[]) {
  return apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid field" })),
  );
}

export function walletInput<T>(schema: ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw invalidWalletInput(...parsed.error.issues.map(({ path }) => path.join(".") || "body"));
  }
  return parsed.data;
}

export function writeM56(
  method: "post" | "put" | "patch",
  path: string,
  permissions: readonly string[],
  target: "wallet" | "card" | "tap" | "create",
  action: (ctx: WriteContext) => WriteResult | Response,
) {
  return writeRoute(
    method,
    path,
    { module: "M56", permission: null },
    async ({ viewer, request, url, params }) => {
      try {
        const permission = permissions.find((candidate) => viewer.permissions.has(candidate));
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
        if (permission === MANAGE && !staff) throw new ApiFailure("forbidden");
        const id = params["id"];
        if (target === "wallet")
          found(heldInScope(mockDb.wallets, viewer).find((row) => row.id === id));
        if (target === "card") {
          const card = found(heldInScope(mockDb.campusCards, viewer).find((row) => row.id === id));
          if (card.holderKind === "staff" && !staff) throw new ApiFailure("forbidden");
        }
        const key = request.headers.get("Idempotency-Key")?.trim();
        if (target !== "tap" && !key) throw invalidWalletInput("Idempotency-Key");
        const replayKey =
          target === "tap" ? null : JSON.stringify([tenantId, userId, method, url.pathname, key]);
        const raw: unknown =
          target === "card" ? undefined : await request.json().catch(() => undefined);
        let state = states.get(mockDb.wallets);
        if (!state) {
          state = { rows: new Map(), pending: new Map() };
          states.set(mockDb.wallets, state);
        }
        const { rows, pending } = state;
        const write = (pending.get(tenantId) ?? Promise.resolve()).then(async () => {
          const cached = replayKey === null ? undefined : rows.get(replayKey);
          if (cached) return json(cached);
          const result = action({
            viewer,
            staffProfileId: staff?.id ?? null,
            now: new Date(),
            raw,
            id,
          });
          if (result instanceof Response) return result;
          for (const row of "opened" in result.row ? result.row.opened : [result.row]) {
            await appendAudit(viewer, {
              module: "M56",
              action: permission,
              targetType: result.targetType,
              targetId: row.id,
              fields: result.fields,
            });
          }
          result.apply();
          if (replayKey !== null) rows.set(replayKey, result.row);
          return json(result.row, result.status);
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

function walletOf(ctx: WriteContext): Wallet {
  return found(heldInScope(mockDb.wallets, ctx.viewer).find((row) => row.id === ctx.id));
}

function entryBase(wallet: Wallet, ctx: WriteContext) {
  return {
    id: newId("wallet-entry"),
    tenantId: wallet.tenantId,
    walletId: wallet.id,
    currency: wallet.currency,
    at: ctx.now.toISOString(),
    clientId: null,
    deviceId: null,
  };
}

function topUp(ctx: WriteContext): WriteResult {
  const wallet = walletOf(ctx);
  const input = walletInput(TopUpInputSchema, ctx.raw);
  if (input.currency !== wallet.currency) throw invalidWalletInput("currency");
  const id = newId("top-up");
  const entry = prepareWalletEntry(wallet, {
    ...entryBase(wallet, ctx),
    kind: "top_up",
    amount: input.amount,
    sourceModule: "M56",
    sourceRefId: id,
    reversesEntryId: null,
    recordedByStaffProfileId: null,
  });
  const row = walletInput(TopUpSchema, {
    ...input,
    id,
    tenantId: wallet.tenantId,
    walletId: wallet.id,
    payerPersonId: ctx.viewer.personId,
    status: "succeeded",
    walletEntryId: entry.id,
    createdAt: entry.at,
    updatedAt: entry.at,
  });
  return {
    status: 201,
    row,
    targetType: "topUp",
    fields: Object.keys(row),
    apply: () => {
      appendWalletEntry(wallet, entry);
      mockDb.topUps.push(row);
    },
  };
}

function setLimit(ctx: WriteContext): WriteResult {
  const wallet = walletOf(ctx);
  if (wallet.holderKind !== "learner") throw new ApiFailure("forbidden");
  const input = walletInput(SpendingLimitInputSchema, ctx.raw);
  const index = mockDb.spendingLimits.findIndex(
    (row) => row.tenantId === wallet.tenantId && row.walletId === wallet.id,
  );
  const row = walletInput(SpendingLimitSchema, {
    ...input,
    id: mockDb.spendingLimits[index]?.id ?? newId("spending-limit"),
    tenantId: wallet.tenantId,
    walletId: wallet.id,
    currency: wallet.currency,
    setByGuardianPersonId: ctx.viewer.personId,
    updatedAt: ctx.now.toISOString(),
  });
  return {
    status: 200,
    row,
    targetType: "spendingLimit",
    fields: Object.keys(row),
    apply: () => {
      if (index < 0) mockDb.spendingLimits.push(row);
      else mockDb.spendingLimits[index] = row;
    },
  };
}

function setStatus(ctx: WriteContext): WriteResult {
  const wallet = walletOf(ctx);
  if (wallet.status === "closed") throw new ApiFailure("conflict");
  const input = walletInput(WalletStatusInputSchema, ctx.raw);
  const row = walletInput(WalletSchema, { ...wallet, ...input, updatedAt: ctx.now.toISOString() });
  return {
    status: 200,
    row,
    targetType: "wallet",
    fields: ["status", "updatedAt"],
    apply: () => {
      Object.assign(wallet, row);
    },
  };
}

function addEntry(ctx: WriteContext): WriteResult {
  const wallet = walletOf(ctx);
  const input = walletInput(WalletEntryInputSchema, ctx.raw);
  if (input.reversesEntryId !== null) {
    const entries = mockDb.walletEntries.filter(
      (row) => row.tenantId === wallet.tenantId && row.walletId === wallet.id,
    );
    const original = entries.find((row) => row.id === input.reversesEntryId);
    if (!original) throw invalidWalletInput("reversesEntryId");
    if (entries.some((row) => row.reversesEntryId === original.id))
      throw new ApiFailure("conflict");
    if (input.amount !== -original.amount) throw invalidWalletInput("amount");
  }
  const row = prepareWalletEntry(wallet, {
    ...entryBase(wallet, ctx),
    ...input,
    sourceModule: null,
    sourceRefId: null,
    recordedByStaffProfileId: ctx.staffProfileId,
  });
  return {
    status: 201,
    row,
    targetType: "walletEntry",
    fields: Object.keys(row),
    apply: () => {
      appendWalletEntry(wallet, row);
    },
  };
}

function openWallets(ctx: WriteContext, bulk: boolean): WriteResult {
  const input = bulk
    ? walletInput(WalletBulkOpenInputSchema, ctx.raw)
    : walletInput(WalletOpenInputSchema, ctx.raw);
  const ids = "holderRefIds" in input ? input.holderRefIds : [input.holderRefId];
  const tenantId = ctx.viewer.tenantId;
  if (
    ids.some(
      (id) =>
        !mockDb.roleProfiles.some(
          (profile) =>
            profile.tenantId === tenantId &&
            profile.id === id &&
            profile.kind === input.holderKind &&
            profile.status === "active",
        ),
    )
  )
    throw invalidWalletInput(bulk ? "holderRefIds" : "holderRefId");
  const opened: Wallet[] = [];
  const skippedHolderRefIds: string[] = [];
  for (const holderRefId of ids) {
    if (
      mockDb.wallets.some(
        (wallet) =>
          wallet.tenantId === tenantId &&
          wallet.holderKind === input.holderKind &&
          wallet.holderRefId === holderRefId &&
          wallet.currency === input.currency,
      )
    ) {
      if (!bulk) throw new ApiFailure("conflict");
      skippedHolderRefIds.push(holderRefId);
    } else {
      opened.push(
        WalletSchema.parse({
          id: newId("wallet"),
          tenantId,
          holderRefId,
          holderKind: input.holderKind,
          currency: input.currency,
          balance: 0,
          status: "active",
          lowBalanceAlert: "lowBalanceAlert" in input ? input.lowBalanceAlert : null,
          updatedAt: ctx.now.toISOString(),
        }),
      );
    }
  }
  return {
    status: 201,
    row: bulk ? { opened, skippedHolderRefIds } : opened[0]!,
    targetType: "wallet",
    fields: ["id", "holderKind", "holderRefId", "currency", "status", "lowBalanceAlert"],
    apply: () => {
      mockDb.wallets.push(...opened);
    },
  };
}

export const m56WriteHandlers = [
  writeM56("post", "/wallets", [MANAGE], "create", (ctx) => openWallets(ctx, false)),
  writeM56("post", "/wallets/bulk-open", [MANAGE], "create", (ctx) => openWallets(ctx, true)),
  writeM56("post", "/wallets/:id/top-ups", [TOPUP], "wallet", topUp),
  writeM56("put", "/wallets/:id/spending-limit", [LIMIT], "wallet", setLimit),
  writeM56("patch", "/wallets/:id", [MANAGE], "wallet", setStatus),
  writeM56("post", "/wallets/:id/entries", [MANAGE], "wallet", addEntry),
];
