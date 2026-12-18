import { TENANT, roleId } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockDb } from "../../../mocks/src/db";
import {
  useEmployerReviews,
  useInternships,
  useLogbookEntries,
  useLogbookSummaries,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("M68 hooks", () => {
  it("loads all four internship endpoints with supplied filters", async () => {
    const tenantId = TENANT.northbridge;
    const userId = mockDb.roleAssignments.find(
      (row) => row.tenantId === tenantId && row.roleId === roleId(tenantId, "admin"),
    )!.userId;
    signInAs({ ...ADMIN, tenantId, userId });
    const internshipId = "intr-nb-sofia";
    const { result } = renderHook(
      () => ({
        internships: useInternships({ status: "active", kind: "internship" }),
        entries: useLogbookEntries({ internshipId, status: "submitted" }),
        reviews: useEmployerReviews({ internshipId }),
        summaries: useLogbookSummaries({ internshipId, decision: "pending" }),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(
      () => {
        const hooks = result.current;
        expect(hooks.internships.data?.items.map((row) => row.id)).toEqual([internshipId]);
        expect(hooks.entries.data?.items.map((row) => row.id)).toEqual(["lgbk-nb-sofia-second"]);
        expect(hooks.reviews.data?.items.map((row) => row.id)).toEqual(["emrv-nb-sofia-mid"]);
        expect(hooks.summaries.data?.items.map((row) => row.id)).toEqual(["lgsu-nb-sofia-pending"]);
      },
      { timeout: 5000 },
    );
  });
});
