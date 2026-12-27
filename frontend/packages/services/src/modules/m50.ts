import {
  AppraisalAiSuggestionSchema,
  AppraisalCycleSchema,
  AppraisalReviewSchema,
  PAGE_SIZE_MAX,
  PdCourseSchema,
  StaffCertificationSchema,
  StaffGoalSchema,
  StaffObservationSchema,
  pageSchema,
  type AppraisalAiDecisionInput,
  type ManagerReviewInput,
  type SelfReviewInput,
  type StaffGoalInput,
  type StaffGoalStatusInput,
  type StaffObservationInput,
} from "@nexus/contracts";
import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { ApiClient, Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { NO_PERSIST, useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const AppraisalCyclePage = pageSchema(AppraisalCycleSchema);
const StaffGoalPage = pageSchema(StaffGoalSchema);
const StaffObservationPage = pageSchema(StaffObservationSchema);
const AppraisalReviewPage = pageSchema(AppraisalReviewSchema);
const PdCoursePage = pageSchema(PdCourseSchema);
const StaffCertificationPage = pageSchema(StaffCertificationSchema);
const AppraisalAiSuggestionPage = pageSchema(AppraisalAiSuggestionSchema);

/** Appraisal comments and suggestions must stay out of the persisted cache (D166, V-2). */
function usePrivateAppraisalQuery<T>(
  key: (scope: KeyScope) => QueryKey,
  fetch: (client: ApiClient, signal: AbortSignal) => Promise<T>,
  enabled = true,
) {
  const { client, scope } = useServices();
  return useQuery({
    queryKey: scope ? key(scope) : ["signed-out"],
    queryFn: ({ signal }) => fetch(client, signal),
    enabled: scope !== null && enabled,
    meta: NO_PERSIST,
  });
}

export function useAppraisalCycles() {
  return useScopedQuery(
    (s) => queryKeys.m50.appraisalCycles(s),
    (c, signal) => c.get("/appraisal-cycles", AppraisalCyclePage, all, { signal }),
  );
}

export function useStaffGoals(staffEmploymentId: string | null = null) {
  const query = staffEmploymentId === null ? all : { ...all, staffEmploymentId };
  return useScopedQuery(
    (s) => queryKeys.m50.staffGoals(s, staffEmploymentId),
    (c, signal) => c.get("/staff-goals", StaffGoalPage, query, { signal }),
  );
}

/** Visits to the lessons of one person, the latest first. */
export function useStaffObservations(staffProfileId: string | null) {
  const query = { ...all, staffProfileId };
  return usePrivateAppraisalQuery(
    (s) => queryKeys.m50.staffObservations(s, staffProfileId),
    (c, signal) => c.get("/staff-observations", StaffObservationPage, query, { signal }),
    staffProfileId !== null,
  );
}

export function useStaffObservation(observationId: string | null) {
  const path = `/staff-observations/${encodeURIComponent(observationId ?? "")}`;
  return usePrivateAppraisalQuery(
    (s) => queryKeys.m50.staffObservation(s, observationId),
    (c, signal) => c.get(path, StaffObservationSchema, undefined, { signal }),
    observationId !== null,
  );
}

export function useAppraisalReviews(
  appraisalCycleId: string | null = null,
  staffEmploymentId: string | null = null,
) {
  const query = {
    ...all,
    ...(appraisalCycleId !== null ? { appraisalCycleId } : {}),
    ...(staffEmploymentId !== null ? { staffEmploymentId } : {}),
  };
  return usePrivateAppraisalQuery(
    (s) => queryKeys.m50.appraisalReviews(s, appraisalCycleId, staffEmploymentId),
    (c, signal) => c.get("/appraisal-reviews", AppraisalReviewPage, query, { signal }),
  );
}

export function useAppraisalReview(appraisalReviewId: string | null) {
  const path = `/appraisal-reviews/${encodeURIComponent(appraisalReviewId ?? "")}`;
  return usePrivateAppraisalQuery(
    (s) => queryKeys.m50.appraisalReview(s, appraisalReviewId),
    (c, signal) => c.get(path, AppraisalReviewSchema, undefined, { signal }),
    appraisalReviewId !== null,
  );
}

export function usePdCourses() {
  return useScopedQuery(
    (s) => queryKeys.m50.pdCourses(s),
    (c, signal) => c.get("/pd-courses", PdCoursePage, all, { signal }),
  );
}

export function useStaffCertifications(staffProfileId: string | null = null) {
  const query = staffProfileId === null ? all : { ...all, staffProfileId };
  return useScopedQuery(
    (s) => queryKeys.m50.staffCertifications(s, staffProfileId),
    (c, signal) => c.get("/staff-certifications", StaffCertificationPage, query, { signal }),
  );
}

export function useAppraisalAiSuggestions(
  observationId: string | null = null,
  appraisalReviewId: string | null = null,
) {
  const query = {
    ...all,
    ...(observationId !== null ? { observationId } : {}),
    ...(appraisalReviewId !== null ? { appraisalReviewId } : {}),
  };
  return usePrivateAppraisalQuery(
    (s) => queryKeys.m50.appraisalAiSuggestions(s, observationId, appraisalReviewId),
    (c, signal) => c.get("/appraisal-ai-suggestions", AppraisalAiSuggestionPage, query, { signal }),
  );
}

const enc = encodeURIComponent;
const noBody = () => undefined;
const goalKeys = (s: KeyScope) => [queryKeys.m50.staffGoals(s, null).slice(0, -1)];
const observationKeys = (s: KeyScope, { observationId }: { observationId: string }) => [
  queryKeys.m50.staffObservations(s, null).slice(0, -1),
  queryKeys.m50.staffObservation(s, observationId),
];
const reviewKeys = (s: KeyScope, { appraisalReviewId }: { appraisalReviewId: string }) => [
  queryKeys.m50.appraisalReviews(s, null, null).slice(0, -2),
  queryKeys.m50.appraisalReview(s, appraisalReviewId),
];
const suggestionKeys = (s: KeyScope) => [
  queryKeys.m50.appraisalAiSuggestions(s, null, null).slice(0, -2),
];

/** M50 writes are online only and stay out of the persisted mutation cache (D166, V-2). */
function useM50Write<Input, Result>(
  path: (input: Input) => string,
  body: (input: Input) => unknown,
  schema: Parser<Result>,
  invalidateKeys: (scope: KeyScope, input: Input) => readonly QueryKey[],
) {
  const { client, scope } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    meta: NO_PERSIST,
    mutationFn: async (input: Input) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const result = await client.send("POST", path(input), body(input), schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all(
        invalidateKeys(scope, input).map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      return result;
    },
  });
}

export function useCreateStaffGoal() {
  return useM50Write(
    () => "/staff-goals",
    (input: StaffGoalInput) => input,
    StaffGoalSchema,
    goalKeys,
  );
}

export function useSetStaffGoalStatus() {
  return useM50Write(
    ({ goalId }: { goalId: string; input: StaffGoalStatusInput }) =>
      `/staff-goals/${enc(goalId)}/status`,
    ({ input }) => input,
    StaffGoalSchema,
    goalKeys,
  );
}

export function useRecordObservation() {
  return useM50Write(
    () => "/staff-observations",
    (input: StaffObservationInput) => input,
    StaffObservationSchema,
    (s) => [queryKeys.m50.staffObservations(s, null).slice(0, -1)],
  );
}

export function useShareObservation() {
  return useM50Write(
    ({ observationId }: { observationId: string }) =>
      `/staff-observations/${enc(observationId)}/share`,
    noBody,
    StaffObservationSchema,
    observationKeys,
  );
}

export function useAcknowledgeObservation() {
  return useM50Write(
    ({ observationId }: { observationId: string }) =>
      `/staff-observations/${enc(observationId)}/acknowledge`,
    noBody,
    StaffObservationSchema,
    observationKeys,
  );
}

export function useSubmitSelfReview() {
  return useM50Write(
    ({ appraisalReviewId }: { appraisalReviewId: string; input: SelfReviewInput }) =>
      `/appraisal-reviews/${enc(appraisalReviewId)}/self-review`,
    ({ input }) => input,
    AppraisalReviewSchema,
    reviewKeys,
  );
}

export function useSubmitManagerReview() {
  return useM50Write(
    ({ appraisalReviewId }: { appraisalReviewId: string; input: ManagerReviewInput }) =>
      `/appraisal-reviews/${enc(appraisalReviewId)}/manager-review`,
    ({ input }) => input,
    AppraisalReviewSchema,
    reviewKeys,
  );
}

export function useSignOffReview() {
  return useM50Write(
    ({ appraisalReviewId }: { appraisalReviewId: string }) =>
      `/appraisal-reviews/${enc(appraisalReviewId)}/sign-off`,
    noBody,
    AppraisalReviewSchema,
    reviewKeys,
  );
}

export function useDecideAppraisalAiSuggestion() {
  return useM50Write(
    ({ suggestionId }: { suggestionId: string; input: AppraisalAiDecisionInput }) =>
      `/appraisal-ai-suggestions/${enc(suggestionId)}/decision`,
    ({ input }) => input,
    AppraisalAiSuggestionSchema,
    suggestionKeys,
  );
}
