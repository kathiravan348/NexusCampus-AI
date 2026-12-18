import { TENANT, USER } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  useGuidanceSessions,
  useJobMatches,
  usePlacementApplications,
  usePlacementDrives,
  usePlacementOffers,
  useRecruiters,
  useResumeReviews,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("M67 hooks", () => {
  it("loads every placement endpoint with supplied filters", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const driveId = "pldr-rv-careers";
    const applicationId = "plap-rv-oliver";
    const { result } = renderHook(
      () => ({
        recruiters: useRecruiters({ status: "active" }),
        drives: usePlacementDrives({ status: "open", recruiterId: "plrc-rv-studio" }),
        applications: usePlacementApplications({ driveId, status: "applied" }),
        offers: usePlacementOffers({ applicationId, status: "offered" }),
        guidance: useGuidanceSessions(),
        reviews: useResumeReviews({ applicationId }),
        matches: useJobMatches({ driveId, decision: "pending" }),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(
      () => {
        const hooks = result.current;
        expect(hooks.recruiters.data?.items.map((row) => row.id)).toEqual(["plrc-rv-studio"]);
        expect(hooks.drives.data?.items.map((row) => row.id)).toEqual([driveId]);
        expect(hooks.applications.data?.items.map((row) => row.id)).toEqual([applicationId]);
        expect(hooks.offers.data?.items).toEqual([]);
        expect(hooks.guidance.data?.items.map((row) => row.id)).toEqual(["plgs-rv-oliver"]);
        expect(hooks.reviews.data?.items).toEqual([]);
        expect(hooks.matches.data?.items.map((row) => row.id)).toEqual(["pljm-rv-mia"]);
      },
      { timeout: 5000 },
    );
  });
});
