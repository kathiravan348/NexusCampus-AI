import {
  ApplicantSchema,
  CvScreeningSuggestionSchema,
  InterviewSchema,
  JobPostSchema,
  OfferSchema,
  OnboardingTaskSchema,
  PAGE_SIZE_MAX,
  PositionSchema,
  StaffEmploymentSchema,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const PositionPage = pageSchema(PositionSchema);
const StaffEmploymentPage = pageSchema(StaffEmploymentSchema);
const OnboardingTaskPage = pageSchema(OnboardingTaskSchema);
const JobPostPage = pageSchema(JobPostSchema);
const ApplicantPage = pageSchema(ApplicantSchema);
const InterviewPage = pageSchema(InterviewSchema);
const OfferPage = pageSchema(OfferSchema);
const CvScreeningSuggestionPage = pageSchema(CvScreeningSuggestionSchema);

export function usePositions() {
  return useScopedQuery(
    (s) => queryKeys.m47.positions(s),
    (c, signal) => c.get("/positions", PositionPage, all, { signal }),
  );
}

export function useStaffEmployments() {
  return useScopedQuery(
    (s) => queryKeys.m47.staffEmployments(s),
    (c, signal) => c.get("/staff-employments", StaffEmploymentPage, all, { signal }),
  );
}

export function useStaffEmployment(staffEmploymentId: string | null) {
  const path = `/staff-employments/${encodeURIComponent(staffEmploymentId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m47.staffEmployment(s, staffEmploymentId),
    (c, signal) => c.get(path, StaffEmploymentSchema, undefined, { signal }),
    staffEmploymentId !== null,
  );
}

export function useOnboardingTasks(staffEmploymentId: string | null = null) {
  const query = staffEmploymentId === null ? all : { ...all, staffEmploymentId };
  return useScopedQuery(
    (s) => queryKeys.m47.onboardingTasks(s, staffEmploymentId),
    (c, signal) => c.get("/onboarding-tasks", OnboardingTaskPage, query, { signal }),
  );
}

export function useJobPosts() {
  return useScopedQuery(
    (s) => queryKeys.m47.jobPosts(s),
    (c, signal) => c.get("/job-posts", JobPostPage, all, { signal }),
  );
}

export function useJobPost(jobPostId: string | null) {
  const path = `/job-posts/${encodeURIComponent(jobPostId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m47.jobPost(s, jobPostId),
    (c, signal) => c.get(path, JobPostSchema, undefined, { signal }),
    jobPostId !== null,
  );
}

export function useApplicants(jobPostId: string | null = null) {
  const query = jobPostId === null ? all : { ...all, jobPostId };
  return useScopedQuery(
    (s) => queryKeys.m47.applicants(s, jobPostId),
    (c, signal) => c.get("/applicants", ApplicantPage, query, { signal }),
  );
}

export function useApplicant(applicantId: string | null) {
  const path = `/applicants/${encodeURIComponent(applicantId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m47.applicant(s, applicantId),
    (c, signal) => c.get(path, ApplicantSchema, undefined, { signal }),
    applicantId !== null,
  );
}

export function useInterviews(applicantId: string | null = null) {
  const query = applicantId === null ? all : { ...all, applicantId };
  return useScopedQuery(
    (s) => queryKeys.m47.interviews(s, applicantId),
    (c, signal) => c.get("/interviews", InterviewPage, query, { signal }),
  );
}

export function useOffers(applicantId: string | null = null) {
  const query = applicantId === null ? all : { ...all, applicantId };
  return useScopedQuery(
    (s) => queryKeys.m47.offers(s, applicantId),
    (c, signal) => c.get("/offers", OfferPage, query, { signal }),
  );
}

export function useCvScreeningSuggestions(applicantId: string | null = null) {
  const query = applicantId === null ? all : { ...all, applicantId };
  return useScopedQuery(
    (s) => queryKeys.m47.cvScreeningSuggestions(s, applicantId),
    (c, signal) => c.get("/cv-screening-suggestions", CvScreeningSuggestionPage, query, { signal }),
  );
}
