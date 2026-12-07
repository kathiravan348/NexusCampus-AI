import {
  AID_APPLICATION,
  AID_AWARD,
  AID_PROGRAMME,
  AID_SPONSOR,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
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
