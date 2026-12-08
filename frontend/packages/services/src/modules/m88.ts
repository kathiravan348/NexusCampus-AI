import {
  ArchiveRecordSchema,
  ArchiveRecordVersionSchema,
  PAGE_SIZE_MAX,
  StatutoryReturnIssueSchema,
  StatutoryReturnPackSchema,
  StatutoryReturnRunSchema,
  pageSchema,
  type ArchiveLegalHoldInput,
  type ArchiveRecord,
  type StatutoryReturnOutcomeInput,
  type StatutoryReturnRun,
  type StatutoryReturnRunInput,
  type StatutoryReturnSubmitInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { ApiRequestError, type Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const StatutoryReturnPackPage = pageSchema(StatutoryReturnPackSchema);
const StatutoryReturnRunPage = pageSchema(StatutoryReturnRunSchema);
const StatutoryReturnIssuePage = pageSchema(StatutoryReturnIssueSchema);
const ArchiveRecordPage = pageSchema(ArchiveRecordSchema);
const ArchiveRecordVersionPage = pageSchema(ArchiveRecordVersionSchema);

export function useStatutoryReturnPacks() {
  return useScopedQuery(
    (s) => queryKeys.m88.statutoryReturnPacks(s),
    (c, signal) => c.get("/statutory-return-packs", StatutoryReturnPackPage, all, { signal }),
  );
}

export function useStatutoryReturnRuns(packId: string | null = null) {
  const query = packId === null ? all : { ...all, packId };
  return useScopedQuery(
    (s) => queryKeys.m88.statutoryReturnRuns(s, packId),
    (c, signal) => c.get("/statutory-return-runs", StatutoryReturnRunPage, query, { signal }),
  );
}

export function useStatutoryReturnRun(runId: string | null) {
  const path = `/statutory-return-runs/${encodeURIComponent(runId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m88.statutoryReturnRun(s, runId),
    (c, signal) => c.get(path, StatutoryReturnRunSchema, undefined, { signal }),
    runId !== null,
  );
}

export function useStatutoryReturnIssues(runId: string | null = null) {
  const query = runId === null ? all : { ...all, runId };
  return useScopedQuery(
    (s) => queryKeys.m88.statutoryReturnIssues(s, runId),
    (c, signal) => c.get("/statutory-return-issues", StatutoryReturnIssuePage, query, { signal }),
  );
}

export function useArchiveRecords() {
  return useScopedQuery(
    (s) => queryKeys.m88.archiveRecords(s),
    (c, signal) => c.get("/archive-records", ArchiveRecordPage, all, { signal }),
  );
}

export function useArchiveRecord(recordId: string | null) {
  const path = `/archive-records/${encodeURIComponent(recordId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m88.archiveRecord(s, recordId),
    (c, signal) => c.get(path, ArchiveRecordSchema, undefined, { signal }),
    recordId !== null,
  );
}

export function useArchiveRecordVersions(recordId: string | null = null) {
  const query = recordId === null ? all : { ...all, recordId };
  return useScopedQuery(
    (s) => queryKeys.m88.archiveRecordVersions(s, recordId),
    (c, signal) => c.get("/archive-record-versions", ArchiveRecordVersionPage, query, { signal }),
  );
}

const enc = encodeURIComponent;
const noBody = () => undefined;

const runWritePrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m88.statutoryReturnRuns(s, null).slice(0, -2),
  queryKeys.m88.statutoryReturnIssues(s, null).slice(0, -1),
];

const archiveWritePrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m88.archiveRecords(s).slice(0, -1),
];

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/**
 * M88 online-only writes (L1, D140): statutory return runs and archive legal holds never enter
 * the outbox. Fails with "Connect to save" when offline and sends a fresh `Idempotency-Key`.
 */
function useM88OnlineWrite<Input, Result>(
  path: (input: Input) => string,
  body: (input: Input) => unknown,
  schema: Parser<Result>,
  prefixes: (s: KeyScope) => readonly QueryKey[],
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: Input) => {
      if (!scope) throw new Error("Sign in before writing");
      if (isOffline()) throw new Error("Connect to save");
      try {
        const result = await client.send("POST", path(input), body(input), schema, {
          headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
        });
        await Promise.all(prefixes(scope).map((queryKey) => qc.invalidateQueries({ queryKey })));
        return result;
      } catch (error) {
        if (error instanceof ApiRequestError && error.offline) {
          throw new Error("Connect to save");
        }
        throw error;
      }
    },
  });
}

export function useStartStatutoryReturnRun() {
  return useM88OnlineWrite<StatutoryReturnRunInput, StatutoryReturnRun>(
    () => "/statutory-return-runs",
    (input) => input,
    StatutoryReturnRunSchema,
    runWritePrefixes,
  );
}

export function useValidateStatutoryReturnRun() {
  return useM88OnlineWrite<{ runId: string }, StatutoryReturnRun>(
    ({ runId }) => `/statutory-return-runs/${enc(runId)}/validate`,
    noBody,
    StatutoryReturnRunSchema,
    runWritePrefixes,
  );
}

export function useSubmitStatutoryReturnRun() {
  return useM88OnlineWrite<
    { runId: string; input: StatutoryReturnSubmitInput },
    StatutoryReturnRun
  >(
    ({ runId }) => `/statutory-return-runs/${enc(runId)}/submit`,
    ({ input }) => input,
    StatutoryReturnRunSchema,
    runWritePrefixes,
  );
}

export function useRecordStatutoryReturnOutcome() {
  return useM88OnlineWrite<
    { runId: string; input: StatutoryReturnOutcomeInput },
    StatutoryReturnRun
  >(
    ({ runId }) => `/statutory-return-runs/${enc(runId)}/outcome`,
    ({ input }) => input,
    StatutoryReturnRunSchema,
    runWritePrefixes,
  );
}

export function useSetArchiveLegalHold() {
  return useM88OnlineWrite<{ recordId: string; input: ArchiveLegalHoldInput }, ArchiveRecord>(
    ({ recordId }) => `/archive-records/${enc(recordId)}/legal-hold`,
    ({ input }) => input,
    ArchiveRecordSchema,
    archiveWritePrefixes,
  );
}
