import {
  FinancialYearClosingSchema,
  FinancialYearSchema,
  JournalEntrySchema,
  LedgerAccountSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type CloseFinancialYearInput,
  type FinancialYearInput,
  type LedgerAccountInput,
  type OpeningBalancesInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { queryKeys } from "../keys";
import { useScopedQuery, useServices } from "../query";
import { useSession } from "../session";

/* Ledger accounts and financial years (NEX-808): writes are online only. */

const YearPage = pageSchema(FinancialYearSchema);
const at = (path: string, id: string | null) =>
  id === null ? path : `${path}/${encodeURIComponent(id)}`;

export function useFinancialYears() {
  return useScopedQuery(queryKeys.m19.financialYears, (c, signal) =>
    c.get("/financial-years", YearPage, { pageSize: PAGE_SIZE_MAX }, { signal }),
  );
}

/** A write in the books; every M19 list is read again afterwards. */
function useBooksWrite<V, T>(
  request: (input: V) => { method: "POST" | "PUT"; path: string; body: unknown },
  schema: z.ZodType<T>,
) {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();
  return useMutation<T, Error, V>({
    mutationFn: (input) => {
      const { method, path, body } = request(input);
      return client.send(method, path, body, schema);
    },
    onSuccess: async () => {
      if (!session) return;
      await qc.invalidateQueries({ queryKey: queryKeys.m19.ledgerAccounts(session).slice(0, -1) });
    },
  });
}

/** Adds (`id: null`) or changes a ledger account. */
export function useSaveLedgerAccount() {
  return useBooksWrite(
    ({ id, input }: { id: string | null; input: LedgerAccountInput }) => ({
      method: id === null ? "POST" : "PUT",
      path: at("/ledger-accounts", id),
      body: input,
    }),
    LedgerAccountSchema,
  );
}

/** Adds (`id: null`) or changes a financial year. */
export function useSaveFinancialYear() {
  return useBooksWrite(
    ({ id, input }: { id: string | null; input: FinancialYearInput }) => ({
      method: id === null ? "POST" : "PUT",
      path: at("/financial-years", id),
      body: input,
    }),
    FinancialYearSchema,
  );
}

export function usePostOpeningBalances() {
  return useBooksWrite(
    ({ id, input }: { id: string; input: OpeningBalancesInput }) => ({
      method: "POST",
      path: `${at("/financial-years", id)}/opening-balances`,
      body: input,
    }),
    JournalEntrySchema,
  );
}

/** Works out the closing of a year. A mutation, so an old answer is never shown again. */
export function useFinancialYearClosing() {
  const { client } = useServices();
  return useMutation({
    mutationFn: (id: string) =>
      client.get(`${at("/financial-years", id)}/closing`, FinancialYearClosingSchema),
    gcTime: 0,
  });
}

export function useCloseFinancialYear() {
  return useBooksWrite(
    ({ id, input }: { id: string; input: CloseFinancialYearInput }) => ({
      method: "POST",
      path: `${at("/financial-years", id)}/close`,
      body: input,
    }),
    FinancialYearSchema,
  );
}
