import {
  RESEARCH_BUDGET_LINE,
  RESEARCH_ETHICS_APPROVAL,
  RESEARCH_GRANT,
  RESEARCH_PROJECT,
  RESEARCH_PUBLICATION,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useResearchBudgetLines,
  useResearchEthicsApprovals,
  useResearchGrants,
  useResearchProject,
  useResearchProjects,
  useResearchPublications,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M71 hooks", () => {
  it("loads all M71 research hooks and filters for Northbridge admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbRobert });
    const { result } = renderHook(
      () => ({
        projects: useResearchProjects(),
        project: useResearchProject(RESEARCH_PROJECT.nbActive),
        noProject: useResearchProject(null),
        grants: useResearchGrants(),
        projectGrants: useResearchGrants(RESEARCH_PROJECT.nbActive),
        budgetLines: useResearchBudgetLines(),
        grantBudgetLines: useResearchBudgetLines(RESEARCH_GRANT.nbAwarded),
        publications: useResearchPublications(),
        projectPublications: useResearchPublications(RESEARCH_PROJECT.nbCompleted),
        ethics: useResearchEthicsApprovals(),
        projectEthics: useResearchEthicsApprovals(RESEARCH_PROJECT.nbProposed),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.projects.data?.total).toBe(3);
        expect(r.project.data?.id).toBe(RESEARCH_PROJECT.nbActive);
        expect(r.noProject.fetchStatus).toBe("idle");
        expect(r.grants.data?.total).toBe(3);
        expect(r.projectGrants.data?.items.map((item) => item.id)).toEqual([
          RESEARCH_GRANT.nbAwarded,
        ]);
        expect(r.budgetLines.data?.total).toBe(5);
        expect(r.grantBudgetLines.data?.items.map((item) => item.id)).toEqual([
          RESEARCH_BUDGET_LINE.nbStaff,
          RESEARCH_BUDGET_LINE.nbEquipment,
          RESEARCH_BUDGET_LINE.nbOverhead,
        ]);
        expect(r.publications.data?.total).toBe(6);
        expect(r.projectPublications.data?.items.map((item) => item.id)).toEqual([
          RESEARCH_PUBLICATION.nbBook,
          RESEARCH_PUBLICATION.nbChapter,
        ]);
        expect(r.ethics.data?.total).toBe(4);
        expect(r.projectEthics.data?.items.map((item) => item.id)).toEqual([
          RESEARCH_ETHICS_APPROVAL.nbConditional,
          RESEARCH_ETHICS_APPROVAL.nbDraft,
        ]);
      },
      { timeout: 5000 },
    );
  });

  it("loads scoped research hooks for Northbridge read-only staff", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbElena });
    const { result } = renderHook(
      () => ({
        projects: useResearchProjects(),
        project: useResearchProject(RESEARCH_PROJECT.nbActive),
        grants: useResearchGrants(),
        publications: useResearchPublications(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.projects.data?.items.map((item) => item.id)).toEqual([
          RESEARCH_PROJECT.nbActive,
          RESEARCH_PROJECT.nbCompleted,
        ]);
        expect(r.project.data?.id).toBe(RESEARCH_PROJECT.nbActive);
        expect(r.grants.data?.items.map((item) => item.id)).toEqual([
          RESEARCH_GRANT.nbAwarded,
          RESEARCH_GRANT.nbClosed,
        ]);
        expect(r.publications.data?.items.map((item) => item.id)).toEqual([
          RESEARCH_PUBLICATION.nbJournal,
          RESEARCH_PUBLICATION.nbConference,
          RESEARCH_PUBLICATION.nbBook,
          RESEARCH_PUBLICATION.nbDataset,
        ]);
      },
      { timeout: 5000 },
    );
  });
});
