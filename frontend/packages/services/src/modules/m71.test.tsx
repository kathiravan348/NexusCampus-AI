import {
  LEARNER,
  PERSON,
  RESEARCH_BUDGET_LINE,
  RESEARCH_ETHICS_APPROVAL,
  RESEARCH_GRANT,
  RESEARCH_PROJECT,
  RESEARCH_PUBLICATION,
  ROLE_PROFILES,
  TENANT,
  USER,
  mockDb,
  resetMockDb,
  roleId,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useDecideResearchEthics,
  useDraftResearchGrant,
  useProposeResearchProject,
  useRecordResearchGrantOutcome,
  useResearchBudgetLines,
  useResearchEthicsApprovals,
  useResearchGrants,
  useResearchProject,
  useResearchProjects,
  useResearchPublications,
  useSetResearchProjectStatus,
  useSubmitResearchEthics,
  useSubmitResearchGrant,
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

const T = { timeout: 5000 };
const nbStaffId = (personId: string) =>
  ROLE_PROFILES.find(
    (p) => p.tenantId === TENANT.northbridge && p.personId === personId && p.kind === "staff",
  )!.id;

const projectInput = () => ({
  clientId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  code: "NB-RES-2027-20",
  title: "Distributed Power Monitoring",
  summary: "Monitors power use in teaching labs.",
  startOn: "2027-02-01",
  endOn: null,
  team: [{ staffProfileId: nbStaffId(PERSON.nbRobert), role: "principal_investigator" as const }],
  learnerIds: [LEARNER.nbJordan],
});
const grantInput = (projectId: string) => ({
  clientId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  projectId,
  sponsorName: "Energy Systems Foundation",
  currency: "USD",
  requestedAmount: 2_500_000,
});
const grantOutcome = {
  outcome: "awarded" as const,
  awardedAmount: 2_000_000,
  awardedOn: "2027-03-01",
  startsOn: "2027-04-01",
  endsOn: "2028-04-01",
};
const ethicsDecision = {
  decision: "approved" as const,
  conditions: null,
  validFrom: "2027-03-10",
  validUntil: "2028-03-10",
};

describe("M71 write hooks", () => {
  it("fails every write hook offline and leaves the outbox empty", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbRobert });
    const db = freshDb();
    const { result } = renderHook(
      () => ({
        propose: useProposeResearchProject(),
        status: useSetResearchProjectStatus(),
        draftGrant: useDraftResearchGrant(),
        submitGrant: useSubmitResearchGrant(),
        grantOutcome: useRecordResearchGrantOutcome(),
        submitEthics: useSubmitResearchEthics(),
        decideEthics: useDecideResearchEthics(),
      }),
      { wrapper: wrapper({ db }) },
    );
    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      reachable.mockReturnValue(false);
      await act(async () => {
        const write = result.current;
        const projectId = RESEARCH_PROJECT.nbProposed;
        const grantId = RESEARCH_GRANT.nbSubmitted;
        const approvalId = RESEARCH_ETHICS_APPROVAL.nbDraft;
        const writes = [
          write.propose.mutateAsync(projectInput()),
          write.status.mutateAsync({ projectId, input: { status: "active", endOn: null } }),
          write.draftGrant.mutateAsync(grantInput(projectId)),
          write.submitGrant.mutateAsync({ grantId, input: { sponsorReference: "REF-1" } }),
          write.grantOutcome.mutateAsync({ grantId, input: grantOutcome }),
          write.submitEthics.mutateAsync({ approvalId }),
          write.decideEthics.mutateAsync({ approvalId, input: ethicsDecision }),
        ];
        await Promise.all(
          writes.map((pending) => expect(pending).rejects.toThrow("Connect to save")),
        );
      });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(await db.outbox.count()).toBe(0);
    } finally {
      fetchSpy.mockRestore();
      reachable.mockRestore();
    }
  });

  it("writes projects, grants and ethics and invalidates lists and details", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbRobert });
    const db = freshDb();
    let projectId: string | null = null;
    const { result, rerender } = renderHook(
      ({ id }: { id: string | null }) => ({
        projects: useResearchProjects(),
        detail: useResearchProject(id),
        grants: useResearchGrants(id),
        publications: useResearchPublications(id),
        ethics: useResearchEthicsApprovals(RESEARCH_PROJECT.nbProposed),
        propose: useProposeResearchProject(),
        setStatus: useSetResearchProjectStatus(),
        draftGrant: useDraftResearchGrant(),
        submitGrant: useSubmitResearchGrant(),
        grantOutcome: useRecordResearchGrantOutcome(),
        submitEthics: useSubmitResearchEthics(),
      }),
      { initialProps: { id: projectId }, wrapper: wrapper({ db }) },
    );
    await waitFor(() => expect(result.current.projects.data?.total).toBe(3), T);
    await act(async () => {
      const created = await result.current.propose.mutateAsync(projectInput());
      projectId = created.id;
    });
    rerender({ id: projectId });
    await waitFor(() => {
      expect(result.current.projects.data?.total).toBe(4);
      expect(result.current.detail.data?.status).toBe("proposed");
      expect(result.current.grants.isSuccess && result.current.publications.isSuccess).toBe(true);
    }, T);

    const { grants, publications } = result.current;
    const input = { status: "active" as const, endOn: null };
    await act(() => result.current.setStatus.mutateAsync({ projectId: projectId!, input }));
    await waitFor(() => {
      expect(result.current.detail.data?.status).toBe("active");
      expect(result.current.grants.dataUpdatedAt).toBeGreaterThan(grants.dataUpdatedAt);
      expect(result.current.publications.dataUpdatedAt).toBeGreaterThan(publications.dataUpdatedAt);
    }, T);

    let grantId = "";
    await act(async () => {
      grantId = (await result.current.draftGrant.mutateAsync(grantInput(projectId!))).id;
    });
    await waitFor(() => expect(result.current.grants.data?.items).toHaveLength(1), T);

    await act(() =>
      result.current.submitGrant.mutateAsync({
        grantId,
        input: { sponsorReference: "ESF-2027-01" },
      }),
    );
    await waitFor(() => expect(result.current.grants.data?.items[0]?.status).toBe("submitted"), T);

    await act(() => result.current.grantOutcome.mutateAsync({ grantId, input: grantOutcome }));
    await waitFor(() => expect(result.current.grants.data?.items[0]?.status).toBe("awarded"), T);

    const approvalId = RESEARCH_ETHICS_APPROVAL.nbDraft;
    await act(() => result.current.submitEthics.mutateAsync({ approvalId }));
    await waitFor(() => {
      expect(result.current.ethics.data?.items).toContainEqual(
        expect.objectContaining({ id: RESEARCH_ETHICS_APPROVAL.nbDraft, status: "submitted" }),
      );
    }, T);

    const teacher = mockDb.roles.find((r) => r.id === roleId(TENANT.northbridge, "teacher"));
    if (teacher) teacher.permissions = [...teacher.permissions, "m71.ethics.decide"];
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbMarcus });
    const decider = renderHook(
      () => ({
        ethics: useResearchEthicsApprovals(RESEARCH_PROJECT.nbProposed),
        decide: useDecideResearchEthics(),
      }),
      { wrapper: wrapper({ db }) },
    );
    await waitFor(() => expect(decider.result.current.ethics.data?.items).toHaveLength(2), T);

    await act(() =>
      decider.result.current.decide.mutateAsync({ approvalId, input: ethicsDecision }),
    );
    await waitFor(() => {
      expect(decider.result.current.ethics.data?.items).toContainEqual(
        expect.objectContaining({
          id: RESEARCH_ETHICS_APPROVAL.nbDraft,
          status: "approved",
          decidedByStaffProfileId: nbStaffId(PERSON.nbMarcus),
        }),
      );
    }, T);
    expect(await db.outbox.count()).toBe(0);
  });
});
