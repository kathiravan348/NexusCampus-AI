import {
  AID_APPLICATION,
  AID_AWARD,
  AID_ELIGIBILITY_MATCH,
  AID_PROGRAMME,
  AID_SPONSOR,
  CALENDAR,
  LEARNER,
  TENANT,
  USER,
  mockDb,
  resetMockDb,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useAidApplication,
  useAidApplications,
  useAidAwards,
  useAidDisbursements,
  useAidEligibilityMatches,
  useAidMeansTests,
  useAidProgrammes,
  useAidRenewalChecks,
  useAidSponsorReports,
  useAidSponsors,
  useApplyForAid,
  useDecideAidApplication,
  useDecideAidEligibilityMatch,
  useReviewAidApplication,
  useSubmitAidApplication,
  useWithdrawAidApplication,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M87 hooks", () => {
  it("loads all M87 aid hooks and filters for Riverside admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        sponsors: useAidSponsors(),
        programmes: useAidProgrammes(),
        applications: useAidApplications(),
        application: useAidApplication(AID_APPLICATION.rvApprovedOffered),
        noApplication: useAidApplication(null),
        meansTests: useAidMeansTests(),
        meansTestsByApp: useAidMeansTests(AID_APPLICATION.rvApprovedOffered),
        awards: useAidAwards(),
        awardsByProgramme: useAidAwards(AID_PROGRAMME.rvSports),
        renewalChecks: useAidRenewalChecks(),
        renewalChecksByAward: useAidRenewalChecks(AID_AWARD.rvSuspended),
        disbursements: useAidDisbursements(),
        disbursementsByAward: useAidDisbursements(AID_AWARD.rvSuspended),
        sponsorReports: useAidSponsorReports(),
        sponsorReportsBySponsor: useAidSponsorReports(AID_SPONSOR.rvGov),
        eligibilityMatches: useAidEligibilityMatches(),
        eligibilityMatchesByApp: useAidEligibilityMatches(AID_APPLICATION.rvSubmitted),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.sponsors.data?.total).toBe(1);
        expect(r.programmes.data?.total).toBe(2);
        expect(r.applications.data?.total).toBe(3);
        expect(r.application.data?.id).toBe(AID_APPLICATION.rvApprovedOffered);
        expect(r.noApplication.fetchStatus).toBe("idle");
        expect(r.meansTests.data?.total).toBe(1);
        expect(r.meansTestsByApp.data?.items).toHaveLength(1);
        expect(r.awards.data?.total).toBe(2);
        expect(r.awardsByProgramme.data?.items).toHaveLength(1);
        expect(r.renewalChecks.data?.total).toBe(1);
        expect(r.renewalChecksByAward.data?.items).toHaveLength(1);
        expect(r.disbursements.data?.total).toBe(1);
        expect(r.disbursementsByAward.data?.items).toHaveLength(1);
        expect(r.sponsorReports.data?.total).toBe(1);
        expect(r.sponsorReportsBySponsor.data?.items).toHaveLength(1);
        expect(r.eligibilityMatches.data?.total).toBe(1);
        expect(r.eligibilityMatchesByApp.data?.items).toHaveLength(1);
        expect(r.eligibilityMatchesByApp.data?.items[0]?.aiGenerated).toBe(true);
      },
      { timeout: 5000 },
    );
  });

  it("loads programmes and own learners' applications for a Riverside guardian", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvGrace });
    const { result } = renderHook(
      () => ({
        programmes: useAidProgrammes(),
        applications: useAidApplications(),
        ownApplication: useAidApplication(AID_APPLICATION.rvApprovedOffered),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.programmes.data?.total).toBe(2);
        expect(r.applications.data?.items.map((item) => item.id)).toEqual([
          AID_APPLICATION.rvApprovedSuspended,
          AID_APPLICATION.rvApprovedOffered,
        ]);
        expect(r.ownApplication.data?.id).toBe(AID_APPLICATION.rvApprovedOffered);
      },
      { timeout: 5000 },
    );
  });
});

const T = { timeout: 5000 };

describe("M87 write hooks", () => {
  it("fails every write hook offline and leaves the outbox empty", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const db = freshDb();
    const { result, unmount } = renderHook(
      () => ({
        applications: useAidApplications(),
        apply: useApplyForAid(),
        submit: useSubmitAidApplication(),
        withdraw: useWithdrawAidApplication(),
        review: useReviewAidApplication(),
        decide: useDecideAidApplication(),
        decideMatch: useDecideAidEligibilityMatch(),
      }),
      { wrapper: wrapper({ db }) },
    );
    await waitFor(() => expect(result.current.applications.data?.total).toBe(3), T);

    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const posts = () =>
      fetchSpy.mock.calls.filter(
        ([req, init]) => (init?.method ?? (req instanceof Request ? req.method : null)) === "POST",
      );
    try {
      reachable.mockReturnValue(false);
      await act(async () => {
        await expect(
          result.current.apply.mutateAsync({
            clientId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            programmeId: AID_PROGRAMME.rvNeed,
            learnerId: LEARNER.rvOliver,
            academicYearId: CALENDAR.riversideSchool,
            statement: "Never store offline.",
            documentFileIds: [],
          }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.submit.mutateAsync({ applicationId: AID_APPLICATION.rvSubmitted }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.withdraw.mutateAsync({ applicationId: AID_APPLICATION.rvSubmitted }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.review.mutateAsync({ applicationId: AID_APPLICATION.rvSubmitted }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.decide.mutateAsync({
            applicationId: AID_APPLICATION.rvSubmitted,
            input: { decision: "approved", note: null },
          }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.decideMatch.mutateAsync({
            matchId: AID_ELIGIBILITY_MATCH.rvPending,
            input: { decision: "accepted" },
          }),
        ).rejects.toThrow("Connect to save");
      });
      await waitFor(() => expect(result.current.decideMatch.isError).toBe(true), T);
      expect(posts()).toHaveLength(0);
      expect(await db.outbox.count()).toBe(0);
      unmount();
    } finally {
      fetchSpy.mockRestore();
      reachable.mockRestore();
    }
  });

  it("applies, submits and withdraws as guardian and refreshes application caches", async () => {
    const prog = mockDb.aidProgrammes.find((p) => p.id === AID_PROGRAMME.rvNeed);
    if (prog) {
      prog.opensOn = "2020-01-01";
      prog.closesOn = "2099-12-31";
    }
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvGrace });
    const db = freshDb();
    let createdId: string | null = null;
    const { result, rerender } = renderHook(
      ({ appId }: { appId: string | null }) => ({
        applications: useAidApplications(),
        detail: useAidApplication(appId),
        apply: useApplyForAid(),
        submit: useSubmitAidApplication(),
        withdraw: useWithdrawAidApplication(),
      }),
      { initialProps: { appId: createdId }, wrapper: wrapper({ db }) },
    );
    await waitFor(() => expect(result.current.applications.data?.total).toBe(2), T);

    await act(async () => {
      const draft = await result.current.apply.mutateAsync({
        clientId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        programmeId: AID_PROGRAMME.rvNeed,
        learnerId: LEARNER.rvOliver,
        academicYearId: CALENDAR.riversideSchool,
        statement: "Applying for term family assistance.",
        documentFileIds: [],
      });
      createdId = draft.id;
    });
    rerender({ appId: createdId });
    await waitFor(() => {
      expect(result.current.applications.data?.total).toBe(3);
      expect(result.current.detail.data?.status).toBe("draft");
    }, T);

    await act(async () => {
      await result.current.submit.mutateAsync({ applicationId: createdId! });
    });
    await waitFor(() => {
      expect(result.current.detail.data?.status).toBe("submitted");
      expect(result.current.detail.data?.submittedAt).not.toBeNull();
    }, T);

    await act(async () => {
      await result.current.withdraw.mutateAsync({ applicationId: createdId! });
    });
    await waitFor(() => {
      expect(result.current.detail.data?.status).toBe("withdrawn");
    }, T);
    expect(await db.outbox.count()).toBe(0);
  });

  it("reviews, decides applications and decides AI matches as manager", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        applications: useAidApplications(),
        detail: useAidApplication(AID_APPLICATION.rvSubmitted),
        matches: useAidEligibilityMatches(AID_APPLICATION.rvSubmitted),
        review: useReviewAidApplication(),
        decide: useDecideAidApplication(),
        decideMatch: useDecideAidEligibilityMatch(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => {
      expect(result.current.detail.data?.status).toBe("submitted");
      expect(result.current.matches.data?.items[0]?.decision).toBe("pending");
    }, T);

    await act(async () => {
      await result.current.review.mutateAsync({ applicationId: AID_APPLICATION.rvSubmitted });
      await result.current.decide.mutateAsync({
        applicationId: AID_APPLICATION.rvSubmitted,
        input: { decision: "approved", note: "Approved by aid committee." },
      });
      await result.current.decideMatch.mutateAsync({
        matchId: AID_ELIGIBILITY_MATCH.rvPending,
        input: { decision: "accepted" },
      });
    });

    await waitFor(() => {
      expect(result.current.detail.data?.status).toBe("approved");
      expect(result.current.detail.data?.decidedAt).not.toBeNull();
      expect(result.current.matches.data?.items[0]?.decision).toBe("accepted");
      expect(result.current.applications.data?.items).toContainEqual(
        expect.objectContaining({ id: AID_APPLICATION.rvSubmitted, status: "approved" }),
      );
    }, T);
  });
});
