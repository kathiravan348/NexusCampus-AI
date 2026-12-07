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
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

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
