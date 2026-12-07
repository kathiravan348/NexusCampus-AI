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
  type ApplicantStageMoveInput,
  type CvScreeningDecisionInput,
  type OfferResponseInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";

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

/** M47 recruitment writes (NEX-415, D162): online only (L1), a new `Idempotency-Key` per call. */
function useM47Write<Input, Result>(
  send: (
    client: ReturnType<typeof useServices>["client"],
    input: Input,
    options: { headers: ReturnType<typeof idempotencyHeaders> },
  ) => Promise<Result>,
  invalidateKeys: (scope: KeyScope) => readonly QueryKey[],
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
      const result = await send(client, input, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all(
        invalidateKeys(scope).map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
      return result;
    },
  });
}

const applicantPrefix = (s: KeyScope) => [queryKeys.m47.applicants(s, null).slice(0, -2)];
const screeningPrefix = (s: KeyScope) => [
  queryKeys.m47.cvScreeningSuggestions(s, null).slice(0, -1),
];
const offerPrefix = (s: KeyScope) => [queryKeys.m47.offers(s, null).slice(0, -1)];

export function useMoveApplicantStage() {
  return useM47Write(
    (
      client,
      { applicantId, input }: { applicantId: string; input: ApplicantStageMoveInput },
      options,
    ) =>
      client.send(
        "POST",
        `/applicants/${encodeURIComponent(applicantId)}/stage`,
        input,
        ApplicantSchema,
        options,
      ),
    applicantPrefix,
  );
}

export function useDecideCvScreening() {
  return useM47Write(
    (
      client,
      { suggestionId, input }: { suggestionId: string; input: CvScreeningDecisionInput },
      options,
    ) =>
      client.send(
        "POST",
        `/cv-screening-suggestions/${encodeURIComponent(suggestionId)}/decision`,
        input,
        CvScreeningSuggestionSchema,
        options,
      ),
    screeningPrefix,
  );
}

export function useSendOffer() {
  return useM47Write(
    (client, { offerId }: { offerId: string }, options) =>
      client.send(
        "POST",
        `/offers/${encodeURIComponent(offerId)}/send`,
        undefined,
        OfferSchema,
        options,
      ),
    offerPrefix,
  );
}

export function useRecordOfferResponse() {
  return useM47Write(
    (client, { offerId, input }: { offerId: string; input: OfferResponseInput }, options) =>
      client.send(
        "POST",
        `/offers/${encodeURIComponent(offerId)}/response`,
        input,
        OfferSchema,
        options,
      ),
    offerPrefix,
  );
}

export function useWithdrawOffer() {
  return useM47Write(
    (client, { offerId }: { offerId: string }, options) =>
      client.send(
        "POST",
        `/offers/${encodeURIComponent(offerId)}/withdraw`,
        undefined,
        OfferSchema,
        options,
      ),
    offerPrefix,
  );
}
