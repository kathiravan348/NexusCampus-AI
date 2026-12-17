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
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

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

export function useCampusCards(filters: CampusCardFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m56.campusCards(s, filters),
    (c, signal) => c.get("/campus-cards", CardPage, { ...all, ...filters }, { signal }),
  );
}

export function useWallets(filters: WalletFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m56.wallets(s, filters),
    (c, signal) => c.get("/wallets", WalletPage, { ...all, ...filters }, { signal }),
  );
}

export function useWallet(walletId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m56.wallet(s, walletId),
    (c, signal) => c.get(walletPath(walletId), WalletSchema, undefined, { signal }),
    Boolean(walletId),
  );
}

export function useWalletEntries(walletId: string | null, filters: WalletEntryFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m56.walletEntries(s, walletId, filters),
    (c, signal) =>
      c.get(`${walletPath(walletId)}/entries`, EntryPage, { ...all, ...filters }, { signal }),
    Boolean(walletId),
  );
}

export function useTopUps(walletId: string | null, filters: TopUpFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m56.topUps(s, walletId, filters),
    (c, signal) =>
      c.get(`${walletPath(walletId)}/top-ups`, TopUpPage, { ...all, ...filters }, { signal }),
    Boolean(walletId),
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

export function useAccessTaps(filters: AccessTapFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m56.accessTaps(s, filters),
    (c, signal) => c.get("/access-taps", TapPage, { ...all, ...filters }, { signal }),
  );
}
