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
} from "@nexus/contracts";
import { useQuery, type QueryKey } from "@tanstack/react-query";
import type { ApiClient } from "../client";
import { queryKeys, type KeyScope } from "../keys";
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

export function useStaffObservations() {
  return usePrivateAppraisalQuery(
    (s) => queryKeys.m50.staffObservations(s),
    (c, signal) => c.get("/staff-observations", StaffObservationPage, all, { signal }),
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
