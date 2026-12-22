import { APP_PROFILE, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
  useMobileAppBuilds,
  useMobileAppListings,
  useMobileAppProfiles,
  useMobileAppReleases,
  useMobileAppSigningKeys,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

it("loads every M77 list with its filters", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const own = { profileId: APP_PROFILE.riverside };
  const { result } = renderHook(
    () => ({
      profiles: useMobileAppProfiles(),
      builds: useMobileAppBuilds(own),
      listings: useMobileAppListings({ ...own, platform: "ios" }),
      releases: useMobileAppReleases({ ...own, track: "production" }),
      keys: useMobileAppSigningKeys({ ...own, status: "active" }),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(
    () => {
      const r = result.current;
      expect(r.profiles.data?.total).toBe(1);
      expect(r.builds.data?.total).toBe(4);
      expect(r.listings.data?.total).toBe(2);
      expect(r.releases.data?.total).toBe(1);
      expect(r.keys.data?.total).toBe(2);
    },
    { timeout: 5000 },
  );
});
