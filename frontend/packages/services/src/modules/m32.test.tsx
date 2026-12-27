import { TENANT, USER, mockDb, resetMockDb, roleId } from "@nexus/mocks";
import { listOutbox } from "@nexus/offline";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useAiMarkingSuggestions,
  useAssignment,
  useAssignmentSubmissions,
  useAssignments,
  useOriginalitySignals,
  usePeerReviews,
  useSaveSubmission,
  useSubmissionFeedback,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M32 hooks", () => {
  it("loads filtered assignments, assignment details and submission records", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => {
        const assignments = useAssignments({ page: 1, pageSize: 100 });
        const essay = assignments.data?.items.find((row) => row.peerReview !== null);
        const assignment = useAssignment(essay?.id ?? null);
        const filtered = useAssignments({
          page: 1,
          pageSize: 25,
          ...(essay ? { courseSpaceId: essay.courseSpaceId } : {}),
        });
        const submissions = useAssignmentSubmissions(essay?.id ?? null);
        const submissionId =
          submissions.data?.items.find((row) => row.status === "returned")?.id ?? null;
        return {
          assignments,
          assignment,
          filtered,
          submissions,
          feedback: useSubmissionFeedback(submissionId),
          reviews: usePeerReviews(submissionId),
          originality: useOriginalitySignals(submissionId),
          suggestions: useAiMarkingSuggestions(submissionId),
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const {
        assignments,
        assignment,
        filtered,
        submissions,
        feedback,
        reviews,
        originality,
        suggestions,
      } = result.current;
      expect(assignments.data?.total).toBe(2);
      expect(assignment.data?.status).toBe("closed");
      expect(filtered.data?.items).toEqual([assignment.data]);
      expect(submissions.data?.total).toBe(2);
      expect(feedback.data?.items[0]?.marks).toBe(26);
      expect(reviews.data?.items[0]?.anonymous).toBe(true);
      expect(originality.data?.items).toEqual([]);
      expect(suggestions.data?.items[0]?.aiGenerated).toBe(true);
    });
  });
});

it("queues a learner submission and refreshes its list when connectivity returns", async () => {
  const tenantId = TENANT.riverside;
  const userId = USER.rvHelen;
  const seed = mockDb.assignmentSubmissions.find((s) => s.tenantId === tenantId)!;
  const learner = mockDb.learners.find((l) => l.id === seed.learnerId)!;
  const assignment = mockDb.assignments.find((a) => a.id === seed.assignmentId)!;
  const user = mockDb.users.find((u) => u.id === userId)!;
  user.personId = learner.personId;
  const grant = mockDb.roleAssignments.find((r) => r.userId === userId)!;
  mockDb.roleAssignments = mockDb.roleAssignments.filter((r) => r.userId !== userId);
  mockDb.roleAssignments.push({ ...grant, roleId: roleId(tenantId, "learner") });
  Object.assign(assignment, {
    status: "published",
    openAt: "2020-01-01T00:00:00Z",
    dueAt: "2099-02-01T00:00:00Z",
    peerReview: null,
    lateUntil: null,
    submissionKinds: ["text"],
  });
  mockDb.assignmentSubmissions = mockDb.assignmentSubmissions.filter(
    (s) => s.assignmentId !== assignment.id,
  );
  signInAs({ ...ADMIN, tenantId, userId });
  const db = freshDb();
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  try {
    const { result } = renderHook(
      () => ({
        save: useSaveSubmission(),
        rows: useAssignmentSubmissions(assignment.id, true),
      }),
      { wrapper: wrapper({ db }) },
    );
    await waitFor(() => expect(result.current.rows.data?.items).toEqual([]));
    online.mockReturnValue(false);
    await act(async () => {
      const response = await result.current.save.mutateAsync({
        assignmentId: assignment.id,
        text: "Offline homework",
        linkUrl: null,
        submit: true,
      });
      expect(response.queued).toBe(true);
    });
    const queued = await listOutbox(db, { tenantId, userId });
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      moduleId: "M32",
      mergeRule: "lww-audited",
      payload: { assignmentId: assignment.id },
    });
    const clientId = queued[0]!.idempotencyKey;
    expect(result.current.rows.data?.total).toBe(0);
    online.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() =>
      expect(result.current.rows.data?.items).toEqual([
        expect.objectContaining({ clientId, learnerId: learner.id, status: "submitted" }),
      ]),
    );
  } finally {
    online.mockRestore();
  }
});
