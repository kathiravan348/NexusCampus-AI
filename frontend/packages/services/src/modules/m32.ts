import {
  AiMarkingSuggestionSchema,
  AssignmentSchema,
  AssignmentSubmissionSchema,
  OriginalitySignalSchema,
  PeerReviewSchema,
  SubmissionFeedbackSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type AssignmentSubmission,
} from "@nexus/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery } from "../query";
import { useSession } from "../session";

const all = { pageSize: PAGE_SIZE_MAX };
const AssignmentPage = pageSchema(AssignmentSchema);
const AssignmentSubmissionPage = pageSchema(AssignmentSubmissionSchema);
const SubmissionFeedbackPage = pageSchema(SubmissionFeedbackSchema);
const PeerReviewPage = pageSchema(PeerReviewSchema);
const OriginalitySignalPage = pageSchema(OriginalitySignalSchema);
const AiMarkingSuggestionPage = pageSchema(AiMarkingSuggestionSchema);

export function useAssignments(courseSpaceId: string | null = null) {
  return useScopedQuery(
    (s) => queryKeys.m32.assignments(s, courseSpaceId),
    (c, signal) =>
      c.get(
        "/assignments",
        AssignmentPage,
        courseSpaceId === null ? all : { ...all, courseSpaceId },
        { signal },
      ),
  );
}

export function useAssignment(assignmentId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m32.assignment(s, assignmentId),
    (c, signal) =>
      c.get(`/assignments/${encodeURIComponent(assignmentId ?? "")}`, AssignmentSchema, undefined, {
        signal,
      }),
    assignmentId !== null,
  );
}

export function useAssignmentSubmissions(assignmentId: string | null, ownOnly = false) {
  return useScopedQuery(
    (s) => [...queryKeys.m32.assignmentSubmissions(s, assignmentId), ...(ownOnly ? ["self"] : [])],
    (c, signal) =>
      c.get(
        `/assignments/${encodeURIComponent(assignmentId ?? "")}/submissions`,
        AssignmentSubmissionPage,
        ownOnly ? { ...all, author: "self" } : all,
        { signal },
      ),
    assignmentId !== null,
  );
}

export function useSubmissionFeedback(submissionId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m32.submissionFeedback(s, submissionId),
    (c, signal) =>
      c.get(
        `/submissions/${encodeURIComponent(submissionId ?? "")}/feedback`,
        SubmissionFeedbackPage,
        all,
        { signal },
      ),
    submissionId !== null,
  );
}

export function usePeerReviews(submissionId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m32.peerReviews(s, submissionId),
    (c, signal) =>
      c.get(
        `/submissions/${encodeURIComponent(submissionId ?? "")}/peer-reviews`,
        PeerReviewPage,
        all,
        { signal },
      ),
    submissionId !== null,
  );
}

export function useOriginalitySignals(submissionId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m32.originalitySignals(s, submissionId),
    (c, signal) =>
      c.get(
        `/submissions/${encodeURIComponent(submissionId ?? "")}/originality`,
        OriginalitySignalPage,
        all,
        { signal },
      ),
    submissionId !== null,
  );
}

export function useAiMarkingSuggestions(submissionId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m32.aiMarkingSuggestions(s, submissionId),
    (c, signal) =>
      c.get(
        `/submissions/${encodeURIComponent(submissionId ?? "")}/ai-suggestions`,
        AiMarkingSuggestionPage,
        all,
        { signal },
      ),
    submissionId !== null,
  );
}

interface SaveSubmission {
  assignmentId: string;
  text: string | null;
  linkUrl: string | null;
  submit: boolean;
}

export function useSaveSubmission() {
  const { session } = useSession();
  const cache = useQueryClient();
  return useOutboxMutation<SaveSubmission, AssignmentSubmission>({
    moduleId: "M32",
    operation: "submission.save",
    mergeRule: "lww-audited",
    send: async (client, { assignmentId, ...answer }, clientId) => {
      const row = await client.send(
        "POST",
        `/assignments/${encodeURIComponent(assignmentId)}/submissions`,
        { ...answer, clientId },
        AssignmentSubmissionSchema,
        { headers: idempotencyHeaders(clientId) },
      );
      if (session) {
        await cache.invalidateQueries({
          queryKey: queryKeys.m32.assignmentSubmissions(session, assignmentId),
        });
      }
      return row;
    },
  });
}
