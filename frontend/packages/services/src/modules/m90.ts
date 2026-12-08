import {
  GovernanceBodySchema,
  GovernanceMeetingSchema,
  GovernanceMinutesAiSummarySchema,
  GovernanceMinutesSchema,
  GovernanceResolutionSchema,
  PAGE_SIZE_MAX,
  PolicyAcknowledgementSchema,
  PolicySchema,
  PolicyVersionSchema,
  pageSchema,
  type GovernanceAiSummaryDecisionInput,
  type GovernanceMeeting,
  type GovernanceMeetingCancelInput,
  type GovernanceMeetingInput,
  type GovernanceMinutes,
  type GovernanceMinutesAiSummary,
  type GovernanceResolution,
  type GovernanceResolutionInput,
  type PolicyAcknowledgement,
  type PolicyAcknowledgementInput,
  type PolicyVersion,
  type PolicyVersionApproveInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { ApiRequestError, type Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const GovernanceBodyPage = pageSchema(GovernanceBodySchema);
const GovernanceMeetingPage = pageSchema(GovernanceMeetingSchema);
const GovernanceResolutionPage = pageSchema(GovernanceResolutionSchema);
const GovernanceMinutesPage = pageSchema(GovernanceMinutesSchema);
const GovernanceMinutesAiSummaryPage = pageSchema(GovernanceMinutesAiSummarySchema);
const PolicyPage = pageSchema(PolicySchema);
const PolicyVersionPage = pageSchema(PolicyVersionSchema);
const PolicyAcknowledgementPage = pageSchema(PolicyAcknowledgementSchema);

export function useGovernanceBodies() {
  return useScopedQuery(
    (s) => queryKeys.m90.governanceBodies(s),
    (c, signal) => c.get("/governance-bodies", GovernanceBodyPage, all, { signal }),
  );
}

export function useGovernanceMeetings(bodyId: string | null = null) {
  const query = bodyId === null ? all : { ...all, bodyId };
  return useScopedQuery(
    (s) => queryKeys.m90.governanceMeetings(s, bodyId),
    (c, signal) => c.get("/governance-meetings", GovernanceMeetingPage, query, { signal }),
  );
}

export function useGovernanceMeeting(meetingId: string | null) {
  const path = `/governance-meetings/${encodeURIComponent(meetingId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m90.governanceMeeting(s, meetingId),
    (c, signal) => c.get(path, GovernanceMeetingSchema, undefined, { signal }),
    meetingId !== null,
  );
}

export function useGovernanceResolutions(meetingId: string | null = null) {
  const query = meetingId === null ? all : { ...all, meetingId };
  return useScopedQuery(
    (s) => queryKeys.m90.governanceResolutions(s, meetingId),
    (c, signal) => c.get("/governance-resolutions", GovernanceResolutionPage, query, { signal }),
  );
}

export function useGovernanceMinutes(meetingId: string | null = null) {
  const query = meetingId === null ? all : { ...all, meetingId };
  return useScopedQuery(
    (s) => queryKeys.m90.governanceMinutes(s, meetingId),
    (c, signal) => c.get("/governance-minutes", GovernanceMinutesPage, query, { signal }),
  );
}

export function useGovernanceMinutesRecord(minutesId: string | null) {
  const path = `/governance-minutes/${encodeURIComponent(minutesId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m90.governanceMinutesRecord(s, minutesId),
    (c, signal) => c.get(path, GovernanceMinutesSchema, undefined, { signal }),
    minutesId !== null,
  );
}

export function useGovernanceMinutesAiSummaries(minutesId: string | null = null) {
  const query = minutesId === null ? all : { ...all, minutesId };
  return useScopedQuery(
    (s) => queryKeys.m90.governanceMinutesAiSummaries(s, minutesId),
    (c, signal) =>
      c.get("/governance-minutes-ai-summaries", GovernanceMinutesAiSummaryPage, query, { signal }),
  );
}

export function usePolicies() {
  return useScopedQuery(
    (s) => queryKeys.m90.policies(s),
    (c, signal) => c.get("/policies", PolicyPage, all, { signal }),
  );
}

export function usePolicy(policyId: string | null) {
  const path = `/policies/${encodeURIComponent(policyId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m90.policy(s, policyId),
    (c, signal) => c.get(path, PolicySchema, undefined, { signal }),
    policyId !== null,
  );
}

export function usePolicyVersions(policyId: string | null = null) {
  const query = policyId === null ? all : { ...all, policyId };
  return useScopedQuery(
    (s) => queryKeys.m90.policyVersions(s, policyId),
    (c, signal) => c.get("/policy-versions", PolicyVersionPage, query, { signal }),
  );
}

export function usePolicyAcknowledgements(policyVersionId: string | null = null) {
  const query = policyVersionId === null ? all : { ...all, policyVersionId };
  return useScopedQuery(
    (s) => queryKeys.m90.policyAcknowledgements(s, policyVersionId),
    (c, signal) => c.get("/policy-acknowledgements", PolicyAcknowledgementPage, query, { signal }),
  );
}

const enc = encodeURIComponent;
const noBody = () => undefined;

const meetingPrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m90.governanceMeetings(s, null).slice(0, -2),
];
const resolutionPrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m90.governanceResolutions(s, null).slice(0, -1),
];
const minutesPrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m90.governanceMinutes(s, null).slice(0, -2),
];
const aiSummaryPrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m90.governanceMinutesAiSummaries(s, null).slice(0, -1),
];
const policyVersionPrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m90.policyVersions(s, null).slice(0, -1),
  queryKeys.m90.policies(s).slice(0, -1),
];

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/**
 * M90 online-only writes (L1, D140): governance and policy-manage writes never enter the outbox.
 * Fails with "Connect to save" when offline and sends a fresh `Idempotency-Key` per call.
 */
function useM90OnlineWrite<Input, Result>(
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

export function useScheduleGovernanceMeeting() {
  return useM90OnlineWrite<GovernanceMeetingInput, GovernanceMeeting>(
    () => "/governance-meetings",
    (input) => input,
    GovernanceMeetingSchema,
    meetingPrefixes,
  );
}

export function useHoldGovernanceMeeting() {
  return useM90OnlineWrite<{ meetingId: string }, GovernanceMeeting>(
    ({ meetingId }) => `/governance-meetings/${enc(meetingId)}/hold`,
    noBody,
    GovernanceMeetingSchema,
    meetingPrefixes,
  );
}

export function useCancelGovernanceMeeting() {
  return useM90OnlineWrite<
    { meetingId: string; input: GovernanceMeetingCancelInput },
    GovernanceMeeting
  >(
    ({ meetingId }) => `/governance-meetings/${enc(meetingId)}/cancel`,
    ({ input }) => input,
    GovernanceMeetingSchema,
    meetingPrefixes,
  );
}

export function useRecordGovernanceResolution() {
  return useM90OnlineWrite<GovernanceResolutionInput, GovernanceResolution>(
    () => "/governance-resolutions",
    (input) => input,
    GovernanceResolutionSchema,
    resolutionPrefixes,
  );
}

export function useApproveGovernanceMinutes() {
  return useM90OnlineWrite<{ minutesId: string }, GovernanceMinutes>(
    ({ minutesId }) => `/governance-minutes/${enc(minutesId)}/approve`,
    noBody,
    GovernanceMinutesSchema,
    minutesPrefixes,
  );
}

export function useDecideGovernanceAiSummary() {
  return useM90OnlineWrite<
    { summaryId: string; input: GovernanceAiSummaryDecisionInput },
    GovernanceMinutesAiSummary
  >(
    ({ summaryId }) => `/governance-minutes-ai-summaries/${enc(summaryId)}/decision`,
    ({ input }) => input,
    GovernanceMinutesAiSummarySchema,
    aiSummaryPrefixes,
  );
}

export function useApprovePolicyVersion() {
  return useM90OnlineWrite<{ versionId: string; input: PolicyVersionApproveInput }, PolicyVersion>(
    ({ versionId }) => `/policy-versions/${enc(versionId)}/approve`,
    ({ input }) => input,
    PolicyVersionSchema,
    policyVersionPrefixes,
  );
}

/** Acknowledges an approved policy version for oneself; queued in L2 outbox when offline (V-2). */
export function useAcknowledgePolicy() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<PolicyAcknowledgementInput, PolicyAcknowledgement>({
    moduleId: "M90",
    operation: "policy.acknowledge",
    mergeRule: "append-only",
    send: async (api, input, idempotencyKey) => {
      const ack = await api.send(
        "POST",
        "/policy-acknowledgements",
        input,
        PolicyAcknowledgementSchema,
        { headers: idempotencyHeaders(idempotencyKey) },
      );
      if (scope) {
        await qc.invalidateQueries({
          queryKey: queryKeys.m90.policyAcknowledgements(scope, null).slice(0, -1),
        });
      }
      return ack;
    },
  });
}
