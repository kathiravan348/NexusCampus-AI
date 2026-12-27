import {
  CatalogueRecordSchema,
  HoldSchema,
  LibraryCopySchema,
  LibraryFineSchema,
  LoanSchema,
  PAGE_SIZE_MAX,
  ReadingRecommendationSchema,
  pageSchema,
  type HoldPlaceInput,
  type Loan,
  type LoanIssueInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const CatalogueRecordPage = pageSchema(CatalogueRecordSchema);
const LibraryCopyPage = pageSchema(LibraryCopySchema);
const LoanPage = pageSchema(LoanSchema);
const HoldPage = pageSchema(HoldSchema);
const LibraryFinePage = pageSchema(LibraryFineSchema);
const ReadingRecommendationPage = pageSchema(ReadingRecommendationSchema);

export function useCatalogueRecords() {
  return useScopedQuery(
    (s) => queryKeys.m39.catalogueRecords(s),
    (c, signal) => c.get("/catalogue-records", CatalogueRecordPage, all, { signal }),
  );
}

export function useCatalogueRecord(recordId: string | null) {
  const path = `/catalogue-records/${encodeURIComponent(recordId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m39.catalogueRecord(s, recordId),
    (c, signal) => c.get(path, CatalogueRecordSchema, undefined, { signal }),
    recordId !== null,
  );
}

export function useLibraryCopies(recordId: string | null = null) {
  const query = recordId === null ? all : { ...all, recordId };
  return useScopedQuery(
    (s) => queryKeys.m39.libraryCopies(s, recordId),
    (c, signal) => c.get("/library-copies", LibraryCopyPage, query, { signal }),
  );
}

/** `open`: only what is still out. */
export function useLoans(borrowerProfileId: string | null = null, open = false) {
  const filters = {
    ...(borrowerProfileId === null ? {} : { borrowerProfileId }),
    ...(open ? { open: "true" } : {}),
  };
  const query = { ...all, ...filters };
  return useScopedQuery(
    (s) => queryKeys.m39.loans(s, filters),
    (c, signal) => c.get("/loans", LoanPage, query, { signal }),
  );
}

export function useHolds(borrowerProfileId: string | null = null) {
  const query = borrowerProfileId === null ? all : { ...all, borrowerProfileId };
  return useScopedQuery(
    (s) => queryKeys.m39.holds(s, borrowerProfileId),
    (c, signal) => c.get("/holds", HoldPage, query, { signal }),
  );
}

/** `open`: only what is still to pay. */
export function useLibraryFines(borrowerProfileId: string | null = null, open = false) {
  const filters = {
    ...(borrowerProfileId === null ? {} : { borrowerProfileId }),
    ...(open ? { open: "true" } : {}),
  };
  const query = { ...all, ...filters };
  return useScopedQuery(
    (s) => queryKeys.m39.libraryFines(s, filters),
    (c, signal) => c.get("/library-fines", LibraryFinePage, query, { signal }),
  );
}

export function useReadingRecommendations(borrowerProfileId: string | null = null) {
  const query = borrowerProfileId === null ? all : { ...all, borrowerProfileId };
  return useScopedQuery(
    (s) => queryKeys.m39.readingRecommendations(s, borrowerProfileId),
    (c, signal) => c.get("/reading-recommendations", ReadingRecommendationPage, query, { signal }),
  );
}

/** Refreshes every M39 loans, holds and library-copies list after a circulation write. */
function refreshCirculation(qc: QueryClient, scope: KeyScope) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.m39.loans(scope, null).slice(0, -1) }),
    qc.invalidateQueries({ queryKey: queryKeys.m39.holds(scope, null).slice(0, -1) }),
    qc.invalidateQueries({ queryKey: queryKeys.m39.libraryCopies(scope, null).slice(0, -1) }),
  ]);
}

/** Issues a copy at the desk via the L2 outbox (M39); replays keep the `clientId`, so a copy is issued once. */
export function useIssueLoan() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<LoanIssueInput, Loan>({
    moduleId: "M39",
    operation: "loan.issue",
    mergeRule: "append-only",
    send: async (client, body, idempotencyKey) => {
      const loan = await client.send("POST", "/loans", body, LoanSchema, {
        headers: idempotencyHeaders(idempotencyKey),
      });
      if (scope) await refreshCirculation(qc, scope);
      return loan;
    },
  });
}

/** An online-only M39 write with a new `Idempotency-Key` per call. */
function useCirculationWrite<Input, Result>(
  send: (
    client: ReturnType<typeof useServices>["client"],
    input: Input,
    options: { headers: ReturnType<typeof idempotencyHeaders> },
  ) => Promise<Result>,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: Input) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const result = await send(client, input, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await refreshCirculation(qc, scope);
      return result;
    },
  });
}

const loanPath = (loanId: string, action: "return" | "renew") =>
  `/loans/${encodeURIComponent(loanId)}/${action}`;

export function useReturnLoan() {
  return useCirculationWrite((client, { loanId }: { loanId: string }, options) =>
    client.send("POST", loanPath(loanId, "return"), undefined, LoanSchema, options),
  );
}

export function useRenewLoan() {
  return useCirculationWrite((client, { loanId }: { loanId: string }, options) =>
    client.send("POST", loanPath(loanId, "renew"), undefined, LoanSchema, options),
  );
}

export function usePlaceHold() {
  return useCirculationWrite((client, { input }: { input: HoldPlaceInput }, options) =>
    client.send("POST", "/holds", input, HoldSchema, options),
  );
}

export function useCancelHold() {
  return useCirculationWrite((client, { holdId }: { holdId: string }, options) =>
    client.send(
      "POST",
      `/holds/${encodeURIComponent(holdId)}/cancel`,
      undefined,
      HoldSchema,
      options,
    ),
  );
}
