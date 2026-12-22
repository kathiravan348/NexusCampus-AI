import {
  InternshipSchema,
  LogbookEntrySchema,
  EmployerReviewSchema,
  LogbookSummarySchema,
  type InternshipInput,
  type InternshipPatch,
  type LogbookWeekInput,
  type LogbookEntry,
  type LogbookReturnInput,
  type EmployerReviewInput,
  type LogbookSummaryDecisionInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useServices } from "../query";

/** A saved or decided week changes the entries and the hour totals. */
const logbookKeys = (scope: KeyScope): readonly QueryKey[] => [
  queryKeys.m68.logbookEntries(scope, null).slice(0, -1),
  queryKeys.m68.internshipHours(scope, null).slice(0, -1),
];

function useOnlineWrite<T, R>(
  method: "POST" | "PATCH",
  request: (vars: T) => { path: string; body?: unknown },
  schema: Parser<R>,
  prefixes: (scope: KeyScope) => readonly QueryKey[],
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const { path, body } = request(vars);
      const result = await client.send(method, path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all(prefixes(scope).map((queryKey) => qc.invalidateQueries({ queryKey })));
      return result;
    },
  });
}

export function useAddInternship() {
  return useOnlineWrite(
    "POST",
    (body: InternshipInput) => ({ path: "/internships", body }),
    InternshipSchema,
    (scope) => [queryKeys.m68.internships(scope, null).slice(0, -1)],
  );
}

export function useUpdateInternship() {
  return useOnlineWrite(
    "PATCH",
    ({ internshipId, input }: { internshipId: string; input: InternshipPatch }) => ({
      path: `/internships/${encodeURIComponent(internshipId)}`,
      body: input,
    }),
    InternshipSchema,
    (scope) => [
      queryKeys.m68.internships(scope, null).slice(0, -1),
      queryKeys.m68.internshipHours(scope, null).slice(0, -1),
    ],
  );
}

export function useApproveLogbookWeek() {
  return useOnlineWrite(
    "POST",
    ({ entryId }: { entryId: string }) => ({
      path: `/logbook-entries/${encodeURIComponent(entryId)}/approve`,
      body: {},
    }),
    LogbookEntrySchema,
    logbookKeys,
  );
}

export function useReturnLogbookWeek() {
  return useOnlineWrite(
    "POST",
    ({ entryId, input }: { entryId: string; input: LogbookReturnInput }) => ({
      path: `/logbook-entries/${encodeURIComponent(entryId)}/return`,
      body: input,
    }),
    LogbookEntrySchema,
    logbookKeys,
  );
}

export function useAddEmployerReview() {
  return useOnlineWrite(
    "POST",
    ({ internshipId, input }: { internshipId: string; input: EmployerReviewInput }) => ({
      path: `/internships/${encodeURIComponent(internshipId)}/employer-reviews`,
      body: input,
    }),
    EmployerReviewSchema,
    (scope) => [queryKeys.m68.employerReviews(scope, null).slice(0, -1)],
  );
}

export function useDecideLogbookSummary() {
  return useOnlineWrite(
    "POST",
    ({ summaryId, input }: { summaryId: string; input: LogbookSummaryDecisionInput }) => ({
      path: `/logbook-summaries/${encodeURIComponent(summaryId)}/decide`,
      body: input,
    }),
    LogbookSummarySchema,
    (scope) => [queryKeys.m68.logbookSummaries(scope, null).slice(0, -1)],
  );
}

export function useSaveLogbookWeek() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<LogbookWeekInput, LogbookEntry>({
    moduleId: "M68",
    operation: "logbook.week",
    mergeRule: "lww-audited",
    send: async (client, body, key) => {
      const result = await client.send("POST", "/logbook-entries", body, LogbookEntrySchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope)
        await Promise.all(logbookKeys(scope).map((queryKey) => qc.invalidateQueries({ queryKey })));
      return result;
    },
  });
}
