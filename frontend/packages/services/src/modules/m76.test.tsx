import { MKT_EXTENSION, MKT_VERSION, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
  useExtensionInstalls,
  useExtensionReviews,
  useExtensionVersions,
  useMarketplaceExtensions,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

it("loads every M76 list with its filters", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const { result } = renderHook(
    () => ({
      extensions: useMarketplaceExtensions({ kind: "module" }),
      versions: useExtensionVersions({ extensionId: MKT_EXTENSION.timetable }),
      reviews: useExtensionReviews({ versionId: MKT_VERSION.timetable }),
      installs: useExtensionInstalls({ status: "installed" }),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(
    () => {
      const r = result.current;
      expect(r.extensions.data?.total).toBe(2);
      expect(r.versions.data?.total).toBe(1);
      expect(r.reviews.data?.total).toBe(1);
      expect(r.installs.data?.total).toBe(1);
    },
    { timeout: 5000 },
  );
});
