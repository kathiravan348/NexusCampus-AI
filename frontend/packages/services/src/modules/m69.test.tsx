import { TENANT, roleId } from "@nexus/mocks";
import { useQueryClient } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { mockDb } from "../../../mocks/src/db";
import {
  useCreditTransfers,
  useExchangeAgreements,
  useExchangeEnrolments,
  useInternationalProfile,
  useInternationalProfiles,
  useMobilityChecklists,
  useVisaRecords,
} from "../index";
import { shouldPersistQuery } from "../query";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("M69 hooks", () => {
  it("loads all seven restricted endpoints with filters", async () => {
    const tenantId = TENANT.northbridge;
    const userId = mockDb.roleAssignments.find(
      (row) => row.tenantId === tenantId && row.roleId === roleId(tenantId, "admin"),
    )!.userId;
    signInAs({ ...ADMIN, tenantId, userId });
    const profileId = "inpr-nb-sofia";
    const agreementId = "exag-nb-lakeshore";
    const { result } = renderHook(
      () => ({
        profiles: useInternationalProfiles({ sponsor: "scholarship" }),
        profile: useInternationalProfile(profileId),
        visas: useVisaRecords({ status: "expired" }),
        agreements: useExchangeAgreements({ status: "active", direction: "both" }),
        enrolments: useExchangeEnrolments({ agreementId, status: "completed" }),
        transfers: useCreditTransfers({ status: "approved" }),
        checklists: useMobilityChecklists({ decision: "pending" }),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(
      () => {
        const hooks = result.current;
        expect(hooks.profiles.data?.items.map((row) => row.id)).toEqual([profileId]);
        expect(hooks.profile.data?.id).toBe(profileId);
        expect(hooks.visas.data?.items.map((row) => row.id)).toEqual(["vsar-nb-aiden-old"]);
        expect(hooks.agreements.data?.items.map((row) => row.id)).toEqual([agreementId]);
        expect(hooks.enrolments.data?.items.map((row) => row.id)).toEqual(["exen-nb-aiden"]);
        expect(hooks.transfers.data?.items.map((row) => row.id)).toEqual(["crtr-nb-approved"]);
        expect(hooks.checklists.data?.items.map((row) => row.id)).toEqual(["mbcl-nb-sofia"]);
      },
      { timeout: 5000 },
    );
  });

  it("keeps mobility checklists out of the persisted cache and skips fetching when disabled", async () => {
    const tenantId = TENANT.northbridge;
    const userId = mockDb.roleAssignments.find(
      (row) => row.tenantId === tenantId && row.roleId === roleId(tenantId, "admin"),
    )!.userId;
    signInAs({ ...ADMIN, tenantId, userId });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { result } = renderHook(
        () => ({
          qc: useQueryClient(),
          profiles: useInternationalProfiles(),
          checklists: useMobilityChecklists({}, false),
        }),
        { wrapper: wrapper({ db: freshDb() }) },
      );
      await waitFor(() => expect(result.current.profiles.isSuccess).toBe(true), { timeout: 5000 });
      const queries = result.current.qc.getQueryCache().getAll();
      const profilesQuery = queries.find((q) => q.queryKey.includes("international-profiles"));
      const checklistsQuery = queries.find((q) => q.queryKey.includes("mobility-checklists"));
      expect(profilesQuery).toBeDefined();
      expect(checklistsQuery).toBeDefined();
      expect(shouldPersistQuery(profilesQuery!)).toBe(true);
      expect(checklistsQuery!.meta?.["persist"]).toBe(false);
      expect(shouldPersistQuery(checklistsQuery!)).toBe(false);
      expect(
        fetchSpy.mock.calls.some(([request]) =>
          (request instanceof Request ? request.url : String(request)).includes(
            "/mobility-checklists",
          ),
        ),
      ).toBe(false);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
