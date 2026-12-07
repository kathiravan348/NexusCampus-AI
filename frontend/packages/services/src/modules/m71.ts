import {
  PAGE_SIZE_MAX,
  ResearchBudgetLineSchema,
  ResearchEthicsApprovalSchema,
  ResearchGrantSchema,
  ResearchProjectSchema,
  ResearchPublicationSchema,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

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
