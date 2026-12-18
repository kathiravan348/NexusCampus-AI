import { TENANT, USER } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  useRiskAssessments,
  useTripAiDrafts,
  useTripConsents,
  useTripPayments,
  useTripRollCalls,
  useTripVersions,
  useTrips,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("M66 hooks", () => {
  it("loads every trip endpoint with supplied filters", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const tripId = "trpm-rv-museum";
    const { result } = renderHook(
      () => ({
        trips: useTrips({ status: "completed" }),
        versions: useTripVersions({ tripId }),
        risks: useRiskAssessments({ tripId }),
        consents: useTripConsents({ tripId }),
        payments: useTripPayments({ tripId }),
        rollCalls: useTripRollCalls({ tripId }),
        drafts: useTripAiDrafts({ tripId, decision: "accepted" }),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(
      () => {
        const hooks = result.current;
        expect(hooks.trips.data?.items.map((row) => row.id)).toEqual([tripId]);
        expect(hooks.versions.data?.items.map((row) => row.id)).toEqual(["trpv-rv-museum"]);
        expect(hooks.risks.data?.items.map((row) => row.id)).toEqual(["trra-rv-museum"]);
        expect(hooks.consents.data?.items.map((row) => row.id)).toEqual([
          "trcn-rv-museum-oliver",
          "trcn-rv-museum-leo",
        ]);
        expect(hooks.payments.data?.items.map((row) => row.id)).toEqual([
          "trpy-rv-museum-oliver",
          "trpy-rv-museum-leo",
        ]);
        expect(hooks.rollCalls.data?.items.map((row) => row.id)).toEqual([
          "trrc-rv-entrance",
          "trrc-rv-exit",
        ]);
        expect(hooks.drafts.data?.items.map((row) => row.id)).toEqual(["trad-rv-museum"]);
      },
      { timeout: 5000 },
    );
  });
});
