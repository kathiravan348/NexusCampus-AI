import {
  CoverAssignmentSchema,
  CoverFairnessRuleSchema,
  CoverLoadSchema,
  CoverProposalSchema,
  CoverRequestSchema,
  PAGE_SIZE_MAX,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const CoverRequestPage = pageSchema(CoverRequestSchema);
const CoverAssignmentPage = pageSchema(CoverAssignmentSchema);
const CoverProposalPage = pageSchema(CoverProposalSchema);
const CoverFairnessRulePage = pageSchema(CoverFairnessRuleSchema);
const CoverLoadPage = pageSchema(CoverLoadSchema);

export function useCoverRequests(date: string | null = null) {
  const query = date === null ? all : { ...all, date };
  return useScopedQuery(
    (s) => queryKeys.m51.coverRequests(s, date),
    (c, signal) => c.get("/cover-requests", CoverRequestPage, query, { signal }),
  );
}

export function useCoverRequest(coverRequestId: string | null) {
  const path = `/cover-requests/${encodeURIComponent(coverRequestId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m51.coverRequest(s, coverRequestId),
    (c, signal) => c.get(path, CoverRequestSchema, undefined, { signal }),
    coverRequestId !== null,
  );
}

export function useCoverAssignments(coverRequestId: string | null = null) {
  const query = coverRequestId === null ? all : { ...all, coverRequestId };
  return useScopedQuery(
    (s) => queryKeys.m51.coverAssignments(s, coverRequestId),
    (c, signal) => c.get("/cover-assignments", CoverAssignmentPage, query, { signal }),
  );
}

export function useCoverProposals(coverRequestId: string | null = null) {
  const query = coverRequestId === null ? all : { ...all, coverRequestId };
  return useScopedQuery(
    (s) => queryKeys.m51.coverProposals(s, coverRequestId),
    (c, signal) => c.get("/cover-proposals", CoverProposalPage, query, { signal }),
  );
}

export function useCoverFairnessRules() {
  return useScopedQuery(
    (s) => queryKeys.m51.coverFairnessRules(s),
    (c, signal) => c.get("/cover-fairness-rules", CoverFairnessRulePage, all, { signal }),
  );
}

export function useCoverLoads(weekStart: string | null = null) {
  const query = weekStart === null ? all : { ...all, weekStart };
  return useScopedQuery(
    (s) => queryKeys.m51.coverLoads(s, weekStart),
    (c, signal) => c.get("/cover-loads", CoverLoadPage, query, { signal }),
  );
}
