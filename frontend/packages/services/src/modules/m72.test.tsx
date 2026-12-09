import {
  ACCREDITATION_CRITERION,
  ACCREDITATION_EVIDENCE_LINK,
  ACCREDITATION_FRAMEWORK,
  ACCREDITATION_SELF_STUDY_REPORT,
  INSTITUTION,
  RESEARCH_PROJECT,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useAccreditationCriteria,
  useAccreditationEvidenceLinks,
  useAccreditationFrameworks,
  useAccreditationSelfStudyReports,
  useLinkAccreditationEvidence,
  useReviewAccreditationEvidence,
  useReviewSelfStudySection,
  useSaveSelfStudySection,
  useSetSelfStudyStatus,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M72 hooks", () => {
  it("loads all M72 accreditation hooks and filters for Northbridge admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbRobert });
    const { result } = renderHook(
      () => ({
        frameworks: useAccreditationFrameworks(),
        criteria: useAccreditationCriteria(),
        globalCriteria: useAccreditationCriteria(ACCREDITATION_FRAMEWORK.globalHeActive),
        evidence: useAccreditationEvidenceLinks(),
        outputEvidence: useAccreditationEvidenceLinks(ACCREDITATION_CRITERION.heResOutputs),
        reports: useAccreditationSelfStudyReports(),
        globalReports: useAccreditationSelfStudyReports(ACCREDITATION_FRAMEWORK.globalHeActive),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.frameworks.data?.items.map((item) => item.id)).toEqual([
          ACCREDITATION_FRAMEWORK.globalHeActive,
          ACCREDITATION_FRAMEWORK.nbDraft,
        ]);
        expect(r.criteria.data?.total).toBe(6);
        expect(r.globalCriteria.data?.total).toBe(5);
        expect(r.evidence.data?.total).toBe(4);
        expect(r.outputEvidence.data?.items.map((item) => item.id)).toEqual([
          ACCREDITATION_EVIDENCE_LINK.nbResearchProject,
          ACCREDITATION_EVIDENCE_LINK.nbPublication,
        ]);
        expect(r.reports.data?.total).toBe(2);
        expect(r.globalReports.data?.items.map((item) => item.id)).toEqual([
          ACCREDITATION_SELF_STUDY_REPORT.nbSubmitted,
        ]);
      },
      { timeout: 5000 },
    );
  });

  it("loads scoped accreditation hooks for Northbridge read-only staff", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbElena });
    const { result } = renderHook(
      () => ({
        frameworks: useAccreditationFrameworks(),
        criteria: useAccreditationCriteria(),
        evidence: useAccreditationEvidenceLinks(),
        reports: useAccreditationSelfStudyReports(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.frameworks.data?.items.map((item) => item.id)).toEqual([
          ACCREDITATION_FRAMEWORK.globalHeActive,
        ]);
        expect(r.criteria.data?.total).toBe(5);
        expect(r.evidence.data?.items.map((item) => item.id)).toEqual([
          ACCREDITATION_EVIDENCE_LINK.nbOutcomeFramework,
          ACCREDITATION_EVIDENCE_LINK.nbResearchProject,
        ]);
        expect(r.reports.data?.items.map((item) => item.id)).toEqual([
          ACCREDITATION_SELF_STUDY_REPORT.nbSubmitted,
        ]);
      },
      { timeout: 5000 },
    );
  });
});

const nb = TENANT.northbridge;
const reportId = ACCREDITATION_SELF_STUDY_REPORT.nbDrafting;
const criterionId = ACCREDITATION_CRITERION.nbDraftLabs;
const linkInput = {
  clientId: "f4b1bcb2-55f8-4fb9-9938-2767c05b7832",
  institutionId: INSTITUTION.northbridge,
  criterionId: ACCREDITATION_CRITERION.heResOutputs,
  sourceModule: "M71",
  sourceRef: { entity: "research_project", id: RESEARCH_PROJECT.nbActive },
  summary: "Research project activity provided for the criterion.",
};
const section = { criterionId, body: "Accreditation section updated by a reviewer." };
const timeout = { timeout: 5000 };

function useWrites() {
  return {
    link: useLinkAccreditationEvidence(),
    reviewEvidence: useReviewAccreditationEvidence(),
    save: useSaveSelfStudySection(),
    reviewSection: useReviewSelfStudySection(),
    status: useSetSelfStudyStatus(),
  };
}

it("refreshes evidence and report lists after every online accreditation write", async () => {
  signInAs({ ...ADMIN, tenantId: nb, userId: USER.nbRobert });
  const db = freshDb();
  const { result } = renderHook(
    () => ({
      ...useWrites(),
      evidence: useAccreditationEvidenceLinks(ACCREDITATION_CRITERION.heResOutputs),
      allEvidence: useAccreditationEvidenceLinks(),
      reports: useAccreditationSelfStudyReports(ACCREDITATION_FRAMEWORK.nbDraft),
    }),
    { wrapper: wrapper({ db }) },
  );
  await waitFor(() => expect(result.current.evidence.data?.total).toBe(2), timeout);

  let evidenceId = "";
  await act(async () => {
    evidenceId = (await result.current.link.mutateAsync(linkInput)).id;
  });
  const readEvidence = () =>
    result.current.evidence.data?.items.find((row) => row.id === evidenceId);
  const readReport = () => result.current.reports.data?.items.find((row) => row.id === reportId);
  await waitFor(() => {
    expect(readEvidence()?.status).toBe("proposed");
    expect(result.current.allEvidence.data?.total).toBe(5);
  }, timeout);
  await act(() =>
    result.current.reviewEvidence.mutateAsync({ evidenceId, input: { decision: "accepted" } }),
  );
  await waitFor(() => expect(readEvidence()?.status).toBe("accepted"), timeout);
  await act(() => result.current.save.mutateAsync({ reportId, input: section }));
  await waitFor(() => expect(readReport()?.sections[0]?.body).toBe(section.body), timeout);
  await act(() => result.current.reviewSection.mutateAsync({ reportId, input: { criterionId } }));
  await waitFor(
    () => expect(readReport()?.sections[0]?.reviewedAt).toEqual(expect.any(String)),
    timeout,
  );
  await act(() => result.current.status.mutateAsync({ reportId, input: { status: "in_review" } }));
  await waitFor(() => expect(readReport()?.status).toBe("in_review"), timeout);
  await act(() => result.current.status.mutateAsync({ reportId, input: { status: "approved" } }));
  await waitFor(() => expect(readReport()?.status).toBe("approved"), timeout);
  expect(await db.outbox.count()).toBe(0);
});

it("rejects all five writes offline without a request or an outbox entry", async () => {
  signInAs({ ...ADMIN, tenantId: nb, userId: USER.nbRobert });
  const db = freshDb();
  const { result } = renderHook(
    () => ({ ...useWrites(), evidence: useAccreditationEvidenceLinks() }),
    { wrapper: wrapper({ db }) },
  );
  await waitFor(() => expect(result.current.evidence.data?.total).toBe(4), timeout);
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  const network = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  try {
    await act(async () => {
      const write = result.current;
      const calls = [
        write.link.mutateAsync(linkInput),
        write.reviewEvidence.mutateAsync({
          evidenceId: ACCREDITATION_EVIDENCE_LINK.nbPublication,
          input: { decision: "accepted" },
        }),
        write.save.mutateAsync({ reportId, input: section }),
        write.reviewSection.mutateAsync({ reportId, input: { criterionId } }),
        write.status.mutateAsync({ reportId, input: { status: "in_review" } }),
      ];
      await Promise.all(calls.map((call) => expect(call).rejects.toThrow("Connect to save")));
    });
    const posts = fetchSpy.mock.calls.filter(
      ([resource, init]) =>
        (init?.method ?? (resource instanceof Request ? resource.method : null)) === "POST",
    );
    expect(posts).toHaveLength(0);
    expect(await db.outbox.count()).toBe(0);
  } finally {
    network.mockRestore();
    fetchSpy.mockRestore();
  }
});
