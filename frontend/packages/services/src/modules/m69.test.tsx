import { TENANT, roleId } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
});
