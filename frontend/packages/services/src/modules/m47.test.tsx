import {
  APPLICANT,
  CV_SCREENING_SUGGESTION,
  JOB_POST,
  OFFER,
  STAFF_EMPLOYMENT,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useApplicant,
  useApplicants,
  useCvScreeningSuggestions,
  useDecideCvScreening,
  useInterviews,
  useJobPost,
  useJobPosts,
  useMoveApplicantStage,
  useOffers,
  useOnboardingTasks,
  usePositions,
  useRecordOfferResponse,
  useSendOffer,
  useStaffEmployment,
  useStaffEmployments,
  useWithdrawOffer,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M47 hooks", () => {
  it("loads positions, employments and recruitment endpoints for Riverside admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        positions: usePositions(),
        employments: useStaffEmployments(),
        employment: useStaffEmployment(STAFF_EMPLOYMENT.rvTom),
        noEmployment: useStaffEmployment(null),
        onboardingTasks: useOnboardingTasks(),
        jobPosts: useJobPosts(),
        jobPost: useJobPost(JOB_POST.rvTeacher),
        noJobPost: useJobPost(null),
        applicants: useApplicants(),
        applicantsByPost: useApplicants(JOB_POST.rvTeacher),
        applicant: useApplicant(APPLICANT.rvHannah),
        noApplicant: useApplicant(null),
        interviews: useInterviews(),
        interviewsByApplicant: useInterviews(APPLICANT.rvDavid),
        offers: useOffers(),
        offersByApplicant: useOffers(APPLICANT.rvDavid),
        screening: useCvScreeningSuggestions(),
        screeningByApplicant: useCvScreeningSuggestions(APPLICANT.rvSamir),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.positions.data?.total).toBe(3);
        expect(r.employments.data?.total).toBe(3);
        expect(r.employment.data?.id).toBe(STAFF_EMPLOYMENT.rvTom);
        expect(r.noEmployment.fetchStatus).toBe("idle");
        expect(r.onboardingTasks.data?.total).toBe(0);
        expect(r.jobPosts.data?.total).toBe(2);
        expect(r.jobPost.data?.id).toBe(JOB_POST.rvTeacher);
        expect(r.noJobPost.fetchStatus).toBe("idle");
        expect(r.applicants.data?.total).toBe(4);
        expect(r.applicantsByPost.data?.items).toHaveLength(4);
        expect(r.applicant.data?.id).toBe(APPLICANT.rvHannah);
        expect(r.noApplicant.fetchStatus).toBe("idle");
        expect(r.interviews.data?.total).toBe(2);
        expect(r.interviewsByApplicant.data?.items).toHaveLength(1);
        expect(r.offers.data?.total).toBe(3);
        expect(r.offersByApplicant.data?.items).toHaveLength(2);
        expect(r.screening.data?.total).toBe(2);
        expect(r.screeningByApplicant.data?.items).toHaveLength(1);
      },
      { timeout: 5000 },
    );
  });

  it("loads onboarding tasks filtered by staffEmploymentId for Little Steps admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsPriya });
    const { result } = renderHook(
      () => ({
        allTasks: useOnboardingTasks(),
        byEmployment: useOnboardingTasks(STAFF_EMPLOYMENT.lsArjun),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        expect(result.current.allTasks.data?.total).toBe(6);
        expect(result.current.byEmployment.data?.items).toHaveLength(6);
      },
      { timeout: 5000 },
    );
  });

  it("moves stage, decides CV screening and updates offers, refreshing lists", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        applicants: useApplicants(),
        claire: useApplicant(APPLICANT.rvClaire),
        screening: useCvScreeningSuggestions(APPLICANT.rvSamir),
        offers: useOffers(),
        moveStage: useMoveApplicantStage(),
        decideScreening: useDecideCvScreening(),
        sendOffer: useSendOffer(),
        recordResponse: useRecordOfferResponse(),
        withdrawOffer: useWithdrawOffer(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        expect(result.current.claire.data?.stage).toBe("applied");
        expect(result.current.screening.data?.items[0]?.decision).toBe("pending");
        expect(result.current.offers.data?.total).toBe(3);
      },
      { timeout: 5000 },
    );

    await act(async () => {
      await result.current.moveStage.mutateAsync({
        applicantId: APPLICANT.rvClaire,
        input: { stage: "screening", rejectionReason: null },
      });
    });
    await waitFor(
      () => {
        expect(result.current.claire.data?.stage).toBe("screening");
        expect(
          result.current.applicants.data?.items.find((a) => a.id === APPLICANT.rvClaire)?.stage,
        ).toBe("screening");
      },
      { timeout: 5000 },
    );

    await act(async () => {
      await result.current.decideScreening.mutateAsync({
        suggestionId: CV_SCREENING_SUGGESTION.rvSamir,
        input: { decision: "accepted" },
      });
    });
    await waitFor(
      () => {
        expect(result.current.screening.data?.items[0]?.decision).toBe("accepted");
      },
      { timeout: 5000 },
    );

    await act(async () => {
      await result.current.sendOffer.mutateAsync({ offerId: OFFER.rvHannahDraft });
    });
    await waitFor(
      () => {
        expect(
          result.current.offers.data?.items.find((o) => o.id === OFFER.rvHannahDraft)?.status,
        ).toBe("sent");
      },
      { timeout: 5000 },
    );

    await act(async () => {
      await result.current.withdrawOffer.mutateAsync({ offerId: OFFER.rvHannahDraft });
      await result.current.recordResponse.mutateAsync({
        offerId: OFFER.rvDavidSent,
        input: { status: "accepted" },
      });
    });
    await waitFor(
      () => {
        expect(
          result.current.offers.data?.items.find((o) => o.id === OFFER.rvHannahDraft)?.status,
        ).toBe("withdrawn");
        expect(
          result.current.offers.data?.items.find((o) => o.id === OFFER.rvDavidSent)?.status,
        ).toBe("accepted");
      },
      { timeout: 5000 },
    );
  });
});
