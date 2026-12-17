import type { AccessTap, SpendingLimit, TopUp } from "@nexus/contracts";
import { GUARDIAN_RELATIONSHIPS } from "./families";
import { PERSON } from "./ids";
import {
  ACCESS_TAP,
  CAMPUS_CARD,
  SPENDING_LIMIT,
  TOP_UP,
  WALLET,
  WALLET_ENTRY,
} from "./ids-stage6-wallet";
import { learnerProfileOf } from "./visitors-gate";
import { CAMPUS_CARDS, WALLET_ENTRIES, WALLETS } from "./wallet";

function walletFor(id: string) {
  const wallet = WALLETS.find((row) => row.id === id);
  if (!wallet) throw new Error(`Missing demo wallet ${id}`);
  return wallet;
}

function guardianFor(wallet: ReturnType<typeof walletFor>): string {
  const link = GUARDIAN_RELATIONSHIPS.find(
    (row) =>
      row.tenantId === wallet.tenantId &&
      learnerProfileOf(row.learnerPersonId) === wallet.holderRefId,
  );
  if (!link) throw new Error(`Missing guardian for demo wallet ${wallet.id}`);
  return link.guardianPersonId;
}

function postedEntryFor(id: string) {
  const entry = WALLET_ENTRIES.find((row) => row.id === id);
  if (!entry) throw new Error(`Missing demo top-up ledger entry ${id}`);
  return entry;
}

function topUp(
  id: string,
  walletId: string,
  status: TopUp["status"],
  amountOrEntry: number | ReturnType<typeof postedEntryFor>,
  payerPersonId?: string,
): TopUp {
  const wallet = walletFor(walletId);
  const createdAt = "2026-12-08T07:59:00Z";
  const entry = typeof amountOrEntry === "number" ? null : amountOrEntry;
  const postedAt = entry?.at ?? createdAt;

  return {
    id,
    tenantId: wallet.tenantId,
    walletId,
    amount: typeof amountOrEntry === "number" ? amountOrEntry : amountOrEntry.amount,
    currency: wallet.currency,
    payerPersonId: payerPersonId ?? guardianFor(wallet),
    provider: "demo-pay",
    providerReference: `dp_${id.slice(3)}`,
    status,
    walletEntryId: entry?.id ?? null,
    createdAt,
    updatedAt: status === "refunded" ? "2026-12-11T12:00:00Z" : postedAt,
  };
}

export const TOP_UPS: readonly TopUp[] = [
  topUp(TOP_UP.lsKavya, WALLET.lsKavya, "succeeded", postedEntryFor(WALLET_ENTRY.lsKavyaCredit)),
  topUp(TOP_UP.lsRohan, WALLET.lsRohan, "failed", 15_000),
  topUp(TOP_UP.rvHelen, WALLET.rvHelen, "pending", 3_000, PERSON.rvHelen),
  topUp(TOP_UP.rvMia, WALLET.rvMia, "refunded", postedEntryFor(WALLET_ENTRY.rvMiaCredit)),
];

function limit(
  id: string,
  walletId: string,
  dailyLimit: number | null,
  weeklyLimit: number,
  blockedCategories: SpendingLimit["blockedCategories"] = [],
): SpendingLimit {
  const wallet = walletFor(walletId);
  return {
    id,
    tenantId: wallet.tenantId,
    walletId,
    setByGuardianPersonId: guardianFor(wallet),
    dailyLimit,
    weeklyLimit,
    currency: wallet.currency,
    blockedCategories,
    updatedAt: "2026-12-08T07:00:00Z",
  };
}

export const SPENDING_LIMITS: readonly SpendingLimit[] = [
  limit(SPENDING_LIMIT.lsKavya, WALLET.lsKavya, 15_000, 45_000, ["events"]),
  limit(SPENDING_LIMIT.rvOliver, WALLET.rvOliver, null, 3_500),
  limit(SPENDING_LIMIT.nbJordan, WALLET.nbJordan, 2_000, 6_000),
  limit(SPENDING_LIMIT.axVijay, WALLET.axVijay, 20_000, 55_000),
  limit(SPENDING_LIMIT.hmEthan, WALLET.hmEthan, 2_000, 6_000),
];

function tap(
  id: string,
  cardId: string,
  readerId: string,
  at: string,
  sequence: number,
  deniedReason: AccessTap["deniedReason"] = null,
): AccessTap {
  const card = CAMPUS_CARDS.find((row) => row.id === cardId);
  if (!card) throw new Error(`Missing demo card ${cardId}`);
  return {
    id,
    tenantId: card.tenantId,
    cardId,
    readerId,
    at,
    result: deniedReason === null ? "granted" : "denied",
    deniedReason,
    clientId: `56ac${String(sequence).padStart(4, "0")}-ed4a-4af1-8ab1-6c4a5b6c7d8e`,
    deviceId: `dev-${readerId}`,
  };
}

export const ACCESS_TAPS: readonly AccessTap[] = [
  tap(ACCESS_TAP.lsKavyaGranted, CAMPUS_CARD.lsKavya, "rdr-ls-main", "2026-12-14T03:15:00Z", 1),
  tap(
    ACCESS_TAP.lsRohanLost,
    CAMPUS_CARD.lsRohan,
    "rdr-ls-main",
    "2026-12-14T03:17:00Z",
    2,
    "card_blocked",
  ),
  tap(
    ACCESS_TAP.rvOliverLate,
    CAMPUS_CARD.rvOliver,
    "rdr-rv-north",
    "2026-12-14T22:05:00Z",
    3,
    "out_of_hours",
  ),
  tap(
    ACCESS_TAP.rvMiaBlocked,
    CAMPUS_CARD.rvMia,
    "rdr-rv-north",
    "2026-12-14T08:07:00Z",
    4,
    "card_blocked",
  ),
  tap(
    ACCESS_TAP.nbSofiaExpired,
    CAMPUS_CARD.nbSofia,
    "rdr-nb-library",
    "2026-12-14T14:10:00Z",
    5,
    "not_permitted",
  ),
  tap(ACCESS_TAP.axKarthikGranted, CAMPUS_CARD.axKarthik, "rdr-ax-main", "2026-12-14T03:05:00Z", 6),
  // The offline reader has not yet synced this card.
  tap(
    ACCESS_TAP.hmChloeUnknown,
    CAMPUS_CARD.hmChloe,
    "rdr-hm-main",
    "2026-12-14T00:20:00Z",
    7,
    "unknown_card",
  ),
];
