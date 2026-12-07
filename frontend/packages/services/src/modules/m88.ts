import {
  ArchiveRecordSchema,
  ArchiveRecordVersionSchema,
  PAGE_SIZE_MAX,
  StatutoryReturnIssueSchema,
  StatutoryReturnPackSchema,
  StatutoryReturnRunSchema,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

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
