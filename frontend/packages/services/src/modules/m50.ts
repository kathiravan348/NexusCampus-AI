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
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const AppraisalCyclePage = pageSchema(AppraisalCycleSchema);
const StaffGoalPage = pageSchema(StaffGoalSchema);
const StaffObservationPage = pageSchema(StaffObservationSchema);
const AppraisalReviewPage = pageSchema(AppraisalReviewSchema);
const PdCoursePage = pageSchema(PdCourseSchema);
const StaffCertificationPage = pageSchema(StaffCertificationSchema);
const AppraisalAiSuggestionPage = pageSchema(AppraisalAiSuggestionSchema);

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
  return useScopedQuery(
    (s) => queryKeys.m50.staffObservations(s),
    (c, signal) => c.get("/staff-observations", StaffObservationPage, all, { signal }),
  );
}

export function useStaffObservation(observationId: string | null) {
  const path = `/staff-observations/${encodeURIComponent(observationId ?? "")}`;
  return useScopedQuery(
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
  return useScopedQuery(
    (s) => queryKeys.m50.appraisalReviews(s, appraisalCycleId, staffEmploymentId),
    (c, signal) => c.get("/appraisal-reviews", AppraisalReviewPage, query, { signal }),
  );
}

export function useAppraisalReview(appraisalReviewId: string | null) {
  const path = `/appraisal-reviews/${encodeURIComponent(appraisalReviewId ?? "")}`;
  return useScopedQuery(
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
  return useScopedQuery(
    (s) => queryKeys.m50.appraisalAiSuggestions(s, observationId, appraisalReviewId),
    (c, signal) => c.get("/appraisal-ai-suggestions", AppraisalAiSuggestionPage, query, { signal }),
  );
}
