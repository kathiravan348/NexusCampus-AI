import { TENANT, roleId } from "@nexus/mocks";
import { useQueryClient } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockDb } from "../../../mocks/src/db";
import {
  useAlumni,
  useAlumniEvents,
  useAppealDrafts,
  useCampaigns,
  useDonations,
  useDonorSegments,
  useEndowmentFunds,
} from "../index";
import { shouldPersistQuery } from "../query";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("M70 hooks", () => {
  it("loads all seven restricted endpoints with filters", async () => {
    const tenantId = TENANT.northbridge;
    const userId = mockDb.roleAssignments.find(
      (row) => row.tenantId === tenantId && row.roleId === roleId(tenantId, "admin"),
    )!.userId;
    signInAs({ ...ADMIN, tenantId, userId });
    const campaignId = "alcp-nb-library";
    const { result } = renderHook(
      () => ({
        qc: useQueryClient(),
        alumni: useAlumni({ status: "active", graduationYear: 2026, consentToContact: true }),
        events: useAlumniEvents({ mode: "online", status: "completed" }),
        funds: useEndowmentFunds(),
        campaigns: useCampaigns({ status: "live", fundId: "endf-nb-library" }),
        donations: useDonations({ campaignId, method: "online", fundId: "endf-nb-library" }),
        segments: useDonorSegments({ decision: "pending" }),
        drafts: useAppealDrafts({ campaignId, decision: "pending" }),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(
      () => {
        const hooks = result.current;
        expect(hooks.alumni.data?.items.map((row) => row.id)).toEqual(["alumn-nb-jordan"]);
        expect(hooks.events.data?.items.map((row) => row.id)).toEqual(["alev-nb-webinar"]);
        expect(hooks.funds.data?.items.map((row) => row.id)).toEqual([
          "endf-nb-general",
          "endf-nb-library",
        ]);
        expect(hooks.campaigns.data?.items.map((row) => row.id)).toEqual([campaignId]);
        expect(hooks.donations.data?.items.map((row) => row.id)).toEqual(["aldn-nb-online"]);
        expect(hooks.segments.data?.items.map((row) => row.id)).toEqual(["alseg-nb-graduates"]);
        expect(hooks.drafts.data?.items.map((row) => row.id)).toEqual(["alap-nb-library"]);
      },
      { timeout: 5000 },
    );
    const m70Queries = result.current.qc
      .getQueryCache()
      .getAll()
      .filter((query) => query.queryKey.includes("m70"));
    expect(m70Queries).toHaveLength(7);
    for (const query of m70Queries) {
      expect(query.meta?.["persist"]).toBe(false);
      expect(shouldPersistQuery(query)).toBe(false);
    }
  });
});
