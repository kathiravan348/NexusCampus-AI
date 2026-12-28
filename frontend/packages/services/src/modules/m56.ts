import {
  AccessTapSchema,
  CampusCardSchema,
  PAGE_SIZE_MAX,
  SpendingLimitSchema,
  TopUpSchema,
  WalletEntrySchema,
  WalletSchema,
  pageSchema,
  type AccessTap,
  type CampusCard,
  type CardHolderKind,
  type TopUpStatus,
  type Wallet,
  type WalletEntryKind,
} from "@nexus/contracts";
import { keepWhilePaging, type PageAsked } from "../pages";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";
import { SEARCH } from "./find";

const all = { pageSize: PAGE_SIZE_MAX };
const CardPage = pageSchema(CampusCardSchema);
const WalletPage = pageSchema(WalletSchema);
const EntryPage = pageSchema(WalletEntrySchema);
const TopUpPage = pageSchema(TopUpSchema);
const TapPage = pageSchema(AccessTapSchema);

export interface CampusCardFilters {
  readonly holderKind?: CardHolderKind;
  readonly status?: CampusCard["status"];
}

export interface WalletFilters {
  readonly holderKind?: CardHolderKind;
  readonly status?: Wallet["status"];
  /** Only wallets whose holder has no card in use. */
  readonly withoutCard?: "true";
}

export interface WalletEntryFilters {
  readonly kind?: WalletEntryKind;
}

export interface TopUpFilters {
  readonly status?: TopUpStatus;
}

export interface AccessTapFilters {
  readonly cardId?: string;
  readonly result?: AccessTap["result"];
}

const walletPath = (walletId: string | null) => `/wallets/${encodeURIComponent(walletId ?? "")}`;

export function useCampusCards(filters: CampusCardFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m56.campusCards(s, filters),
    (c, signal) => c.get("/campus-cards", CardPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

const DIGITS = /^\d{4}$/;

/** Cards that end in these four digits. They go in a body and are never written to the device. */
export function useCampusCardsEnding(
  last4: string,
  status: CampusCard["status"] | undefined,
  enabled = true,
) {
  const wanted = { cardNumberLast4: last4, ...(status ? { status } : {}) };
  return useScopedQuery(
    (s) => queryKeys.m56.campusCards(s, { ending: wanted }),
    (c, signal) => c.send("POST", "/campus-cards/search", wanted, CardPage, { signal }),
    enabled && DIGITS.test(last4),
    NO_PERSIST,
    { gcTime: SEARCH.gcTime },
  );
}

export function useWallets(filters: WalletFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m56.wallets(s, filters),
    (c, signal) => c.get("/wallets", WalletPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

/** Wallets whose holder has an active card that ends in these four digits; private like `useCampusCardsEnding`. */
export function useWalletsEnding(
  last4: string,
  status: Wallet["status"] | undefined,
  enabled = true,
) {
  const wanted = { cardNumberLast4: last4, ...(status ? { status } : {}) };
  return useScopedQuery(
    (s) => queryKeys.m56.wallets(s, { ending: wanted }),
    (c, signal) => c.send("POST", "/wallets/search", wanted, WalletPage, { signal }),
    enabled && DIGITS.test(last4),
    NO_PERSIST,
    { gcTime: SEARCH.gcTime },
  );
}

export function useWallet(walletId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m56.wallet(s, walletId),
    (c, signal) => c.get(walletPath(walletId), WalletSchema, undefined, { signal }),
    Boolean(walletId),
  );
}

export function useWalletEntries(
  walletId: string | null,
  filters: WalletEntryFilters & Partial<PageAsked> = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m56.walletEntries(s, walletId, filters),
    (c, signal) =>
      c.get(`${walletPath(walletId)}/entries`, EntryPage, { ...all, ...filters }, { signal }),
    Boolean(walletId),
    undefined,
    keepWhilePaging(filters),
  );
}

export function useTopUps(
  walletId: string | null,
  filters: TopUpFilters & Partial<PageAsked> = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m56.topUps(s, walletId, filters),
    (c, signal) =>
      c.get(`${walletPath(walletId)}/top-ups`, TopUpPage, { ...all, ...filters }, { signal }),
    Boolean(walletId),
    undefined,
    keepWhilePaging(filters),
  );
}

export function useSpendingLimit(walletId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m56.spendingLimit(s, walletId),
    (c, signal) =>
      c.get(`${walletPath(walletId)}/spending-limit`, SpendingLimitSchema, undefined, { signal }),
    Boolean(walletId),
  );
}

export function useAccessTaps(filters: AccessTapFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m56.accessTaps(s, filters),
    (c, signal) => c.get("/access-taps", TapPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}
