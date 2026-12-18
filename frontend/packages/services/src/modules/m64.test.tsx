import { TENANT, USER } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  useCampusEvents,
  useClubMemberships,
  useClubs,
  useEventPlanDrafts,
  useEventRegistrations,
  useHousePoints,
  useHouses,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("M64 hooks", () => {
  it("loads every activities endpoint with supplied filters", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        events: useCampusEvents({ kind: "sports" }),
        clubs: useClubs({ active: true }),
        memberships: useClubMemberships({ clubId: "aclb-rv-athletics" }),
        registrations: useEventRegistrations({ status: "attended" }),
        houses: useHouses({ active: true }),
        points: useHousePoints({ houseId: "ahse-rv-cedar" }),
        drafts: useEventPlanDrafts({ decision: "accepted" }),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(
      () => {
        const hooks = result.current;
        expect(hooks.events.data?.items.map((row) => row.id)).toEqual(["cevt-rv-relay-meet"]);
        expect(hooks.clubs.data?.items.map((row) => row.id)).toEqual(["aclb-rv-athletics"]);
        expect(hooks.memberships.data?.items.map((row) => row.id)).toEqual(["acmem-rv-athletics"]);
        expect(hooks.registrations.data?.items.map((row) => row.id)).toEqual(["evreg-rv-relay"]);
        expect(hooks.houses.data?.items.map((row) => row.id)).toEqual([
          "ahse-rv-cedar",
          "ahse-rv-willow",
        ]);
        expect(hooks.points.data?.items.map((row) => row.id)).toEqual([
          "ahpt-rv-correction",
          "ahpt-rv-duplicate",
          "ahpt-rv-relay",
        ]);
        expect(hooks.drafts.data?.items.map((row) => row.id)).toEqual(["evplan-rv-accepted"]);
      },
      { timeout: 5000 },
    );
  });
});
