import {
  ACCREDITATION_CRITERION,
  ACCREDITATION_EVIDENCE_LINK,
  ACCREDITATION_FRAMEWORK,
  ACCREDITATION_SELF_STUDY_REPORT,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useAccreditationCriteria,
  useAccreditationEvidenceLinks,
  useAccreditationFrameworks,
  useAccreditationSelfStudyReports,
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
