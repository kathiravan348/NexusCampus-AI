import {
  PAGE_SIZE_MAX,
  ResearchBudgetLineSchema,
  ResearchEthicsApprovalSchema,
  ResearchGrantSchema,
  ResearchProjectSchema,
  ResearchPublicationSchema,
  pageSchema,
  type ResearchEthicsApproval,
  type ResearchEthicsDecisionInput,
  type ResearchGrant,
  type ResearchGrantInput,
  type ResearchGrantOutcomeInput,
  type ResearchGrantSubmitInput,
  type ResearchProject,
  type ResearchProjectInput,
  type ResearchProjectStatusInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { ApiRequestError, type Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const ResearchProjectPage = pageSchema(ResearchProjectSchema);
const ResearchGrantPage = pageSchema(ResearchGrantSchema);
const ResearchBudgetLinePage = pageSchema(ResearchBudgetLineSchema);
const ResearchPublicationPage = pageSchema(ResearchPublicationSchema);
const ResearchEthicsApprovalPage = pageSchema(ResearchEthicsApprovalSchema);

export function useResearchProjects() {
  return useScopedQuery(
    (s) => queryKeys.m71.researchProjects(s),
    (c, signal) => c.get("/research-projects", ResearchProjectPage, all, { signal }),
  );
}

export function useResearchProject(projectId: string | null) {
  const path = `/research-projects/${encodeURIComponent(projectId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m71.researchProject(s, projectId),
    (c, signal) => c.get(path, ResearchProjectSchema, undefined, { signal }),
    projectId !== null,
  );
}

export function useResearchGrants(projectId: string | null = null) {
  const query = projectId === null ? all : { ...all, projectId };
  return useScopedQuery(
    (s) => queryKeys.m71.researchGrants(s, projectId),
    (c, signal) => c.get("/research-grants", ResearchGrantPage, query, { signal }),
  );
}

export function useResearchBudgetLines(grantId: string | null = null) {
  const query = grantId === null ? all : { ...all, grantId };
  return useScopedQuery(
    (s) => queryKeys.m71.researchBudgetLines(s, grantId),
    (c, signal) => c.get("/research-budget-lines", ResearchBudgetLinePage, query, { signal }),
  );
}

export function useResearchPublications(projectId: string | null = null) {
  const query = projectId === null ? all : { ...all, projectId };
  return useScopedQuery(
    (s) => queryKeys.m71.researchPublications(s, projectId),
    (c, signal) => c.get("/research-publications", ResearchPublicationPage, query, { signal }),
  );
}

export function useResearchEthicsApprovals(projectId: string | null = null) {
  const query = projectId === null ? all : { ...all, projectId };
  return useScopedQuery(
    (s) => queryKeys.m71.researchEthicsApprovals(s, projectId),
    (c, signal) =>
      c.get("/research-ethics-approvals", ResearchEthicsApprovalPage, query, { signal }),
  );
}

const enc = encodeURIComponent;
const noBody = () => undefined;

const projectWritePrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m71.researchProjects(s).slice(0, -1),
];

const grantWritePrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m71.researchGrants(s, null).slice(0, -1),
];

const projectStatusWritePrefixes = (s: KeyScope): readonly QueryKey[] => [
  ...projectWritePrefixes(s),
  ...grantWritePrefixes(s),
  queryKeys.m71.researchPublications(s, null).slice(0, -1),
];

const ethicsWritePrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m71.researchEthicsApprovals(s, null).slice(0, -1),
];

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/**
 * M71 online-only writes (L1, D140): research projects, grants and ethics decisions never enter
 * the outbox. Fails with "Connect to save" when offline and sends a fresh `Idempotency-Key`.
 */
function useM71OnlineWrite<Input, Result>(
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

export function useProposeResearchProject() {
  return useM71OnlineWrite<ResearchProjectInput, ResearchProject>(
    () => "/research-projects",
    (input) => input,
    ResearchProjectSchema,
    projectWritePrefixes,
  );
}

export function useSetResearchProjectStatus() {
  return useM71OnlineWrite<
    { projectId: string; input: ResearchProjectStatusInput },
    ResearchProject
  >(
    ({ projectId }) => `/research-projects/${enc(projectId)}/status`,
    ({ input }) => input,
    ResearchProjectSchema,
    projectStatusWritePrefixes,
  );
}

export function useDraftResearchGrant() {
  return useM71OnlineWrite<ResearchGrantInput, ResearchGrant>(
    () => "/research-grants",
    (input) => input,
    ResearchGrantSchema,
    grantWritePrefixes,
  );
}

export function useSubmitResearchGrant() {
  return useM71OnlineWrite<{ grantId: string; input: ResearchGrantSubmitInput }, ResearchGrant>(
    ({ grantId }) => `/research-grants/${enc(grantId)}/submit`,
    ({ input }) => input,
    ResearchGrantSchema,
    grantWritePrefixes,
  );
}

export function useRecordResearchGrantOutcome() {
  return useM71OnlineWrite<{ grantId: string; input: ResearchGrantOutcomeInput }, ResearchGrant>(
    ({ grantId }) => `/research-grants/${enc(grantId)}/outcome`,
    ({ input }) => input,
    ResearchGrantSchema,
    grantWritePrefixes,
  );
}

export function useSubmitResearchEthics() {
  return useM71OnlineWrite<{ approvalId: string }, ResearchEthicsApproval>(
    ({ approvalId }) => `/research-ethics-approvals/${enc(approvalId)}/submit`,
    noBody,
    ResearchEthicsApprovalSchema,
    ethicsWritePrefixes,
  );
}

export function useDecideResearchEthics() {
  return useM71OnlineWrite<
    { approvalId: string; input: ResearchEthicsDecisionInput },
    ResearchEthicsApproval
  >(
    ({ approvalId }) => `/research-ethics-approvals/${enc(approvalId)}/decision`,
    ({ input }) => input,
    ResearchEthicsApprovalSchema,
    ethicsWritePrefixes,
  );
}
