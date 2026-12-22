import { TENANT, USER, WEB_SITE, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useWebsitePageDrafts, useWebsitePages, useWebsites } from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

it("loads every M78 list with its filters", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const { result } = renderHook(
    () => ({
      sites: useWebsites(),
      pages: useWebsitePages({ siteId: WEB_SITE.riversideSchool, status: "archived" }),
      drafts: useWebsitePageDrafts({ decision: "pending" }),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(
    () => {
      expect(result.current.sites.data?.total).toBe(1);
      expect(result.current.pages.data?.total).toBe(1);
      expect(result.current.drafts.data?.total).toBe(1);
    },
    { timeout: 5000 },
  );
});
