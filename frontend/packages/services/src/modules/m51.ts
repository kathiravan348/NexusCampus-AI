import {
  CoverAssignmentSchema,
  CoverFairnessRuleSchema,
  CoverLoadSchema,
  CoverProposalSchema,
  CoverRequestSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type CoverAssignment,
  type CoverManualAssignInput,
  type CoverOverrideInput,
  type CoverProposal,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";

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

export function useCoverAssignments(
  coverRequestId: string | null = null,
  date: string | null = null,
  enabled = true,
) {
  const query = {
    ...all,
    ...(coverRequestId === null ? {} : { coverRequestId }),
    ...(date === null ? {} : { date }),
  };
  return useScopedQuery(
    (s) => queryKeys.m51.coverAssignments(s, coverRequestId, date),
    (c, signal) => c.get("/cover-assignments", CoverAssignmentPage, query, { signal }),
    enabled,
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

const enc = encodeURIComponent;
const noBody = () => undefined;

const coverWritePrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m51.coverRequests(s, null).slice(0, -2),
  queryKeys.m51.coverAssignments(s, null, null).slice(0, -2),
  queryKeys.m51.coverProposals(s, null).slice(0, -1),
  queryKeys.m51.coverLoads(s, null).slice(0, -1),
];

/** M51 manager writes (NEX-375): online only (L1), a new `Idempotency-Key` per call. */
function useM51OnlineWrite<Input, Result>(
  path: (input: Input) => string,
  body: (input: Input) => unknown,
  schema: Parser<Result>,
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
      const result = await client.send("POST", path(input), body(input), schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all(
        coverWritePrefixes(scope).map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
      return result;
    },
  });
}

export function useAcceptCoverProposal() {
  return useM51OnlineWrite<{ coverProposalId: string }, CoverProposal>(
    ({ coverProposalId }) => `/cover-proposals/${enc(coverProposalId)}/accept`,
    noBody,
    CoverProposalSchema,
  );
}

export function useOverrideCoverProposal() {
  return useM51OnlineWrite<{ coverProposalId: string; input: CoverOverrideInput }, CoverProposal>(
    ({ coverProposalId }) => `/cover-proposals/${enc(coverProposalId)}/override`,
    ({ input }) => input,
    CoverProposalSchema,
  );
}

export function useAssignCover() {
  return useM51OnlineWrite<CoverManualAssignInput, CoverAssignment>(
    () => "/cover-assignments",
    (input) => input,
    CoverAssignmentSchema,
  );
}

export function useNotifyCover() {
  return useM51OnlineWrite<{ coverAssignmentId: string }, CoverAssignment>(
    ({ coverAssignmentId }) => `/cover-assignments/${enc(coverAssignmentId)}/notify`,
    noBody,
    CoverAssignmentSchema,
  );
}

export function useCancelCover() {
  return useM51OnlineWrite<{ coverAssignmentId: string }, CoverAssignment>(
    ({ coverAssignmentId }) => `/cover-assignments/${enc(coverAssignmentId)}/cancel`,
    noBody,
    CoverAssignmentSchema,
  );
}

/** Marks the viewer's own cover assignment done via the L2 outbox (M51, NEX-375). */
export function useMarkCoverDone() {
  const { scope } = useServices();
  const qc = useQueryClient();

  return useOutboxMutation<{ coverAssignmentId: string }, CoverAssignment>({
    moduleId: "M51",
    operation: "cover.done",
    mergeRule: "lww-audited",
    send: async (client, { coverAssignmentId }, idempotencyKey) => {
      const assignment = await client.send(
        "POST",
        `/cover-assignments/${enc(coverAssignmentId)}/done`,
        undefined,
        CoverAssignmentSchema,
        { headers: idempotencyHeaders(idempotencyKey) },
      );
      if (scope) {
        await Promise.all(
          coverWritePrefixes(scope).map((queryKey) => qc.invalidateQueries({ queryKey })),
        );
      }
      return assignment;
    },
  });
}
