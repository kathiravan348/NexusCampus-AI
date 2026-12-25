import { LEARNER, mockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { useLearner, useLearnerDocuments, useLearnerEnrolments, useLearners } from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("M13 hooks", () => {
  it("loads the learner list, a learner, and their enrolments and documents", async () => {
    signInAs(ADMIN);
    const learnerId = LEARNER.lsKavya;
    const { result } = renderHook(
      () => ({
        learners: useLearners(),
        learner: useLearner(learnerId),
        enrolments: useLearnerEnrolments(learnerId),
        documents: useLearnerDocuments(learnerId),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      expect(result.current.learners.data?.items).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: learnerId })]),
      );
      expect(result.current.learner.data).toMatchObject({
        id: learnerId,
        tenantId: ADMIN.tenantId,
      });
      expect(result.current.enrolments.data?.items).toMatchObject([{ learnerId }]);
      expect(result.current.documents.data?.items).toMatchObject([{ learnerId }]);
    });
  });

  it("loads every learner of a large institution, not only the first page", async () => {
    signInAs(ADMIN);
    const row = mockDb.learners.find((learner) => learner.tenantId === ADMIN.tenantId)!;
    for (let n = 0; n < 230; n++) {
      mockDb.learners.push({ ...row, id: `lrn-many-${n}`, learnerNumber: `MANY-${n}` });
    }
    const { result } = renderHook(() => useLearners(), { wrapper: wrapper({ db: freshDb() }) });
    await waitFor(() =>
      expect(result.current.data?.items.map((learner) => learner.id)).toContain("lrn-many-229"),
    );
    expect(result.current.data?.items).toHaveLength(result.current.data!.total);
  });
});
