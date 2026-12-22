import {
  AccessTapSchema,
  CampusCardSchema,
  SpendingLimitSchema,
  TopUpSchema,
  WalletBulkOpenResultSchema,
  WalletEntrySchema,
  WalletSchema,
  type AccessTapInput,
  type AccessTap,
  type CampusCardIssueInput,
  type CampusCardReplaceInput,
  type TopUpInput,
  type SpendingLimitInput,
  type WalletBulkOpenInput,
  type WalletOpenInput,
  type WalletStatusInput,
  type WalletEntryInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useServices } from "../query";

const wallets = (s: KeyScope) => queryKeys.m56.wallets(s, null).slice(0, -2);
const cards = (s: KeyScope) => queryKeys.m56.campusCards(s, null).slice(0, -1);
const taps = (s: KeyScope) => queryKeys.m56.accessTaps(s, null).slice(0, -1);

function useOnlineWrite<T, R>(
  method: "POST" | "PUT" | "PATCH",
  request: (vars: T) => { path: string; body?: unknown },
  schema: Parser<R>,
  prefix: (scope: KeyScope) => QueryKey,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false)
        throw new Error("Connect to save");
      const { path, body } = request(vars);
      const result = await client.send(method, path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await qc.invalidateQueries({ queryKey: prefix(scope) });
      return result;
    },
  });
}

const walletPath = (id: string) => `/wallets/${encodeURIComponent(id)}`;

export function useOpenWallet() {
  return useOnlineWrite(
    "POST",
    (input: WalletOpenInput) => ({ path: "/wallets", body: input }),
    WalletSchema,
    wallets,
  );
}

export function useBulkOpenWallets() {
  return useOnlineWrite(
    "POST",
    (input: WalletBulkOpenInput) => ({ path: "/wallets/bulk-open", body: input }),
    WalletBulkOpenResultSchema,
    wallets,
  );
}

export function useTopUpWallet() {
  return useOnlineWrite(
    "POST",
    ({ walletId, input }: { walletId: string; input: TopUpInput }) => ({
      path: `${walletPath(walletId)}/top-ups`,
      body: input,
    }),
    TopUpSchema,
    wallets,
  );
}

export function useSetSpendingLimit() {
  return useOnlineWrite(
    "PUT",
    ({ walletId, input }: { walletId: string; input: SpendingLimitInput }) => ({
      path: `${walletPath(walletId)}/spending-limit`,
      body: input,
    }),
    SpendingLimitSchema,
    wallets,
  );
}

export function useSetWalletStatus() {
  return useOnlineWrite(
    "PATCH",
    ({ walletId, input }: { walletId: string; input: WalletStatusInput }) => ({
      path: walletPath(walletId),
      body: input,
    }),
    WalletSchema,
    wallets,
  );
}

export function useAddWalletEntry() {
  return useOnlineWrite(
    "POST",
    ({ walletId, input }: { walletId: string; input: WalletEntryInput }) => ({
      path: `${walletPath(walletId)}/entries`,
      body: input,
    }),
    WalletEntrySchema,
    wallets,
  );
}

function useCardAction(action: "report-lost" | "block") {
  return useOnlineWrite(
    "POST",
    ({ cardId }: { cardId: string }) => ({
      path: `/campus-cards/${encodeURIComponent(cardId)}/${action}`,
    }),
    CampusCardSchema,
    cards,
  );
}

export function useReportCardLost() {
  return useCardAction("report-lost");
}

export function useBlockCard() {
  return useCardAction("block");
}

export function useIssueCampusCard() {
  return useOnlineWrite(
    "POST",
    (input: CampusCardIssueInput) => ({ path: "/campus-cards", body: input }),
    CampusCardSchema,
    cards,
  );
}

export function useReplaceCampusCard() {
  return useOnlineWrite(
    "POST",
    ({ cardId, ...input }: { cardId: string } & CampusCardReplaceInput) => ({
      path: `/campus-cards/${encodeURIComponent(cardId)}/replace`,
      body: input,
    }),
    CampusCardSchema,
    cards,
  );
}

export function useRecordAccessTap() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<AccessTapInput, AccessTap>({
    moduleId: "M56",
    operation: "access.tap",
    mergeRule: "append-only",
    send: async (client, body, key) => {
      const result = await client.send("POST", "/access-taps", body, AccessTapSchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope) await qc.invalidateQueries({ queryKey: taps(scope) });
      return result;
    },
  });
}
