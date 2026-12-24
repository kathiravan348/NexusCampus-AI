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
  StaffMemberSchema,
  pageSchema,
  type ApplicantStageMoveInput,
  type CvScreeningDecisionInput,
  type EmploymentStatusInput,
  type InterviewOutcomeInput,
  type OfferResponseInput,
  type PositionInput,
  type PositionStatusInput,
  type StaffRecordInput,
  type StaffRecordUpdate,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const PositionPage = pageSchema(PositionSchema);
const StaffMemberPage = pageSchema(StaffMemberSchema);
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

/** Staff profiles with names, where the viewer may read staff records; `enabled` = the viewer holds that right. */
export function useStaffMembers(enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m47.staffMembers(s),
    (c, signal) => c.get("/staff-members", StaffMemberPage, all, { signal }),
    enabled,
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

const enc = encodeURIComponent;

/** M47 writes (NEX-415, NEX-416, D162): online only (L1), a new `Idempotency-Key` per call. */
function useM47Write<Input, Result>(
  path: (input: Input) => string,
  body: (input: Input) => unknown,
  schema: Parser<Result>,
  invalidateKeys: (scope: KeyScope) => readonly QueryKey[],
  method: (input: Input) => "POST" | "PUT" = () => "POST",
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: Input) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const result = await client.send(method(input), path(input), body(input), schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all(
        invalidateKeys(scope).map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
      return result;
    },
  });
}

const noBody = () => undefined;
const applicantPrefix = (s: KeyScope) => [queryKeys.m47.applicants(s, null).slice(0, -2)];
const screeningPrefix = (s: KeyScope) => [
  queryKeys.m47.cvScreeningSuggestions(s, null).slice(0, -1),
];
const offerPrefix = (s: KeyScope) => [queryKeys.m47.offers(s, null).slice(0, -1)];
const positionPrefix = (s: KeyScope) => [queryKeys.m47.positions(s)];
const employmentPrefix = (s: KeyScope) => [queryKeys.m47.staffEmployments(s).slice(0, -1)];
const onboardingPrefix = (s: KeyScope) => [queryKeys.m47.onboardingTasks(s, null).slice(0, -1)];
/** A record also changes how many people fill a position, and the staff profile it belongs to. */
const staffPrefixes = (s: KeyScope) => [
  ...employmentPrefix(s),
  ...positionPrefix(s),
  queryKeys.m47.staffMembers(s),
];
const jobPostPrefix = (s: KeyScope) => [queryKeys.m47.jobPosts(s).slice(0, -1)];
const interviewPrefix = (s: KeyScope) => [queryKeys.m47.interviews(s, null).slice(0, -1)];

export function useMoveApplicantStage() {
  return useM47Write(
    ({ applicantId }: { applicantId: string; input: ApplicantStageMoveInput }) =>
      `/applicants/${enc(applicantId)}/stage`,
    ({ input }) => input,
    ApplicantSchema,
    applicantPrefix,
  );
}

export function useDecideCvScreening() {
  return useM47Write(
    ({ suggestionId }: { suggestionId: string; input: CvScreeningDecisionInput }) =>
      `/cv-screening-suggestions/${enc(suggestionId)}/decision`,
    ({ input }) => input,
    CvScreeningSuggestionSchema,
    screeningPrefix,
  );
}

export function useSendOffer() {
  return useM47Write(
    ({ offerId }: { offerId: string }) => `/offers/${enc(offerId)}/send`,
    noBody,
    OfferSchema,
    offerPrefix,
  );
}

export function useRecordOfferResponse() {
  return useM47Write(
    ({ offerId }: { offerId: string; input: OfferResponseInput }) =>
      `/offers/${enc(offerId)}/response`,
    ({ input }) => input,
    OfferSchema,
    offerPrefix,
  );
}

export function useWithdrawOffer() {
  return useM47Write(
    ({ offerId }: { offerId: string }) => `/offers/${enc(offerId)}/withdraw`,
    noBody,
    OfferSchema,
    offerPrefix,
  );
}

export function useCompleteOnboardingTask() {
  return useM47Write(
    ({ taskId }: { taskId: string }) => `/onboarding-tasks/${enc(taskId)}/done`,
    noBody,
    OnboardingTaskSchema,
    onboardingPrefix,
  );
}

export function useSetPositionStatus() {
  return useM47Write(
    ({ positionId }: { positionId: string; input: PositionStatusInput }) =>
      `/positions/${enc(positionId)}/status`,
    ({ input }) => input,
    PositionSchema,
    positionPrefix,
  );
}

export function useSetEmploymentStatus() {
  return useM47Write(
    ({ staffEmploymentId }: { staffEmploymentId: string; input: EmploymentStatusInput }) =>
      `/staff-employments/${enc(staffEmploymentId)}/status`,
    ({ input }) => input,
    StaffEmploymentSchema,
    staffPrefixes,
  );
}

export function usePublishJobPost() {
  return useM47Write(
    ({ jobPostId }: { jobPostId: string }) => `/job-posts/${enc(jobPostId)}/publish`,
    noBody,
    JobPostSchema,
    jobPostPrefix,
  );
}

export function useCloseJobPost() {
  return useM47Write(
    ({ jobPostId }: { jobPostId: string }) => `/job-posts/${enc(jobPostId)}/close`,
    noBody,
    JobPostSchema,
    jobPostPrefix,
  );
}

export function useRecordInterviewOutcome() {
  return useM47Write(
    ({ interviewId }: { interviewId: string; input: InterviewOutcomeInput }) =>
      `/interviews/${enc(interviewId)}/outcome`,
    ({ input }) => input,
    InterviewSchema,
    interviewPrefix,
  );
}

/** Creates a position (`id` null) or changes one that is not closed. */
export function useSavePosition() {
  return useM47Write(
    ({ id }: { id: string | null; input: PositionInput }) =>
      id === null ? "/positions" : `/positions/${enc(id)}`,
    ({ input }) => input,
    PositionSchema,
    positionPrefix,
    ({ id }) => (id === null ? "POST" : "PUT"),
  );
}

export function useCreateStaffRecord() {
  return useM47Write(
    () => "/staff-employments",
    (input: StaffRecordInput) => input,
    StaffEmploymentSchema,
    staffPrefixes,
  );
}

export function useUpdateStaffRecord() {
  return useM47Write(
    ({ id }: { id: string; input: StaffRecordUpdate }) => `/staff-employments/${enc(id)}`,
    ({ input }) => input,
    StaffEmploymentSchema,
    staffPrefixes,
    () => "PUT",
  );
}
