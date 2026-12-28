import {
  AccessTapSchema,
  CampusCardSchema,
  CampusCardSearchSchema,
  CardHolderKindSchema,
  IdSchema,
  SpendingLimitSchema,
  TopUpSchema,
  TopUpStatusSchema,
  WalletEntryKindSchema,
  WalletEntrySchema,
  WalletSchema,
  WalletSearchSchema,
  pageSchema,
  type Wallet,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import {
  found,
  get,
  list,
  ok,
  type RouteContext,
  searched,
  sorted,
  newest,
  namedIn,
  param,
} from "./route";
import { readBody, writeRoute } from "./write";

const MANAGE = { module: "M56", permission: "m56.wallet.manage" } as const;
const READ = { module: "M56", permission: "m56.wallet.read" } as const;

export function heldInScope<T extends Pick<Wallet, "tenantId" | "holderKind" | "holderRefId">>(
  rows: readonly T[],
  viewer: Viewer,
): T[] {
  const tenantRows = ofTenant(rows, viewer.tenantId);
  if (viewer.permissions.has(MANAGE.permission)) return tenantRows;

  const learnerIds = ownLearnerIds(viewer);
  const learnerPeople = new Set(
    ofTenant(mockDb.learners, viewer.tenantId)
      .filter((learner) => learnerIds.has(learner.id))
      .map((learner) => learner.personId),
  );
  // Cards and wallets reference role profiles, while ownLearnerIds returns learner record ids.
  const profiles = ofTenant(mockDb.roleProfiles, viewer.tenantId);
  return tenantRows.filter((row) => {
    const profile = profiles.find(
      (profile) => profile.id === row.holderRefId && profile.kind === row.holderKind,
    );
    if (!profile) return false;
    return profile.kind === "learner"
      ? learnerPeople.has(profile.personId)
      : profile.personId === viewer.personId;
  });
}

function filterValue<T>(
  url: URL,
  key: string,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
): T | null {
  const value = url.searchParams.get(key)?.trim() ?? null;
  if (value === null) return null;
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ApiFailure("invalid_request", [{ path: key, message: "Invalid filter value" }]);
  }
  return parsed.data;
}

const newestFirst =
  <T>(time: (row: T) => string) =>
  (a: T, b: T) =>
    Date.parse(time(b)) - Date.parse(time(a));

function walletOf(ctx: RouteContext): Wallet {
  return found(heldInScope(mockDb.wallets, ctx.viewer).find((row) => row.id === ctx.params["id"]));
}

function forWallet<T extends { tenantId: string; walletId: string }>(
  rows: readonly T[],
  wallet: Wallet,
): T[] {
  return ofTenant(rows, wallet.tenantId).filter((row) => row.walletId === wallet.id);
}

export const m56Handlers = [
  get("/campus-cards", READ, (ctx) => {
    const holderKind = filterValue(ctx.url, "holderKind", CardHolderKindSchema);
    const status = filterValue(ctx.url, "status", CampusCardSchema.shape.status);
    const rows = heldInScope(mockDb.campusCards, ctx.viewer).filter(
      (row) =>
        (holderKind === null || row.holderKind === holderKind) &&
        (status === null || row.status === status),
    );
    return list(
      ctx,
      sorted(
        rows.filter(namedIn(ctx.url)),
        newest((row) => row.issuedOn),
      ),
      pageSchema(CampusCardSchema),
    );
  }),
  writeRoute("post", "/campus-cards/search", READ, async (ctx) => {
    const wanted = await readBody(ctx.request, CampusCardSearchSchema);
    const rows = heldInScope(mockDb.campusCards, ctx.viewer).filter(
      (row) =>
        row.cardNumberLast4 === wanted.cardNumberLast4 &&
        (wanted.status === undefined || row.status === wanted.status),
    );
    const order = newest<(typeof rows)[number]>((row) => row.issuedOn);
    return searched(ctx, sorted(rows, order), wanted, (row) => row, pageSchema(CampusCardSchema));
  }),
  writeRoute("post", "/wallets/search", READ, async (ctx) => {
    const wanted = await readBody(ctx.request, WalletSearchSchema);
    const holders = new Set(
      heldInScope(mockDb.campusCards, ctx.viewer)
        .filter((card) => card.status === "active")
        .filter((card) => card.cardNumberLast4 === wanted.cardNumberLast4)
        .map((card) => `${card.holderKind}:${card.holderRefId}`),
    );
    const rows = heldInScope(mockDb.wallets, ctx.viewer).filter(
      (row) =>
        holders.has(`${row.holderKind}:${row.holderRefId}`) &&
        (wanted.status === undefined || row.status === wanted.status),
    );
    const order = newest<(typeof rows)[number]>((row) => row.updatedAt);
    return searched(ctx, sorted(rows, order), wanted, (row) => row, pageSchema(WalletSchema));
  }),
  get("/wallets", READ, (ctx) => {
    const holderKind = filterValue(ctx.url, "holderKind", CardHolderKindSchema);
    const status = filterValue(ctx.url, "status", WalletSchema.shape.status);
    const withCard = new Set(
      param(ctx.url, "withoutCard") === "true"
        ? heldInScope(mockDb.campusCards, ctx.viewer)
            .filter((card) => card.status === "active")
            .map((card) => `${card.holderKind}:${card.holderRefId}`)
        : [],
    );
    const rows = heldInScope(mockDb.wallets, ctx.viewer).filter(
      (row) =>
        !withCard.has(`${row.holderKind}:${row.holderRefId}`) &&
        (holderKind === null || row.holderKind === holderKind) &&
        (status === null || row.status === status),
    );
    return list(
      ctx,
      sorted(
        rows,
        newest((row) => row.updatedAt),
      ),
      pageSchema(WalletSchema),
    );
  }),
  get("/wallets/:id", READ, (ctx) => ok(WalletSchema, walletOf(ctx))),
  get("/wallets/:id/entries", READ, (ctx) => {
    const wallet = walletOf(ctx);
    const kind = filterValue(ctx.url, "kind", WalletEntryKindSchema);
    const rows = forWallet(mockDb.walletEntries, wallet)
      .filter((row) => kind === null || row.kind === kind)
      // The ledger is stored in posting order. Use that order to break timestamp ties.
      .reverse()
      .sort(newestFirst((row) => row.at));
    return list(ctx, rows, pageSchema(WalletEntrySchema));
  }),
  get("/wallets/:id/top-ups", READ, (ctx) => {
    const wallet = walletOf(ctx);
    const status = filterValue(ctx.url, "status", TopUpStatusSchema);
    const rows = forWallet(mockDb.topUps, wallet)
      .filter((row) => status === null || row.status === status)
      .sort(newestFirst((row) => row.createdAt));
    return list(ctx, rows, pageSchema(TopUpSchema));
  }),
  get("/wallets/:id/spending-limit", READ, (ctx) =>
    ok(SpendingLimitSchema, found(forWallet(mockDb.spendingLimits, walletOf(ctx))[0])),
  ),
  get("/access-taps", MANAGE, (ctx) => {
    const cardId = filterValue(ctx.url, "cardId", IdSchema);
    const result = filterValue(ctx.url, "result", AccessTapSchema.shape.result);
    const { tenantId } = ctx.viewer;
    if (cardId !== null) {
      found(ofTenant(mockDb.campusCards, tenantId).find((row) => row.id === cardId));
    }
    const rows = ofTenant(mockDb.accessTaps, tenantId)
      .filter(
        (row) =>
          (cardId === null || row.cardId === cardId) && (result === null || row.result === result),
      )
      .sort(newestFirst((row) => row.at));
    return list(ctx, rows, pageSchema(AccessTapSchema));
  }),
];
