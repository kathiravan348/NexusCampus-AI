import { COVER_IDS, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useCoverAssignments,
  useCoverFairnessRules,
  useCoverLoads,
  useCoverProposals,
  useCoverRequest,
  useCoverRequests,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

const nb = TENANT.northbridge;
const nbIds = COVER_IDS[nb];

describe("M51 hooks", () => {
  it("loads all M51 endpoints and filters for Northbridge admin", async () => {
    signInAs({ ...ADMIN, tenantId: nb, userId: USER.nbRobert });
    const { result } = renderHook(
      () => ({
        requests: useCoverRequests(),
        requestsByDate: useCoverRequests("2026-10-19"),
        request: useCoverRequest(nbIds.reqCovered),
        noRequest: useCoverRequest(null),
        assignments: useCoverAssignments(),
        assignmentsByReq: useCoverAssignments(nbIds.reqCovered),
        proposals: useCoverProposals(),
        proposalsByReq: useCoverProposals(nbIds.reqOpen),
        fairnessRules: useCoverFairnessRules(),
        loads: useCoverLoads(),
        loadsByWeek: useCoverLoads("2026-10-12"),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const r = result.current;
      expect(r.requests.data?.total).toBe(3);
      expect(r.requestsByDate.data?.items).toHaveLength(1);
      expect(r.requestsByDate.data?.items[0]?.id).toBe(nbIds.reqOpen);
      expect(r.request.data?.id).toBe(nbIds.reqCovered);
      expect(r.noRequest.fetchStatus).toBe("idle");
      expect(r.assignments.data?.total).toBe(2);
      expect(r.assignmentsByReq.data?.items).toHaveLength(1);
      expect(r.proposals.data?.total).toBe(2);
      expect(r.proposals.data?.items.every((item) => item.aiGenerated)).toBe(true);
      expect(r.proposalsByReq.data?.items).toHaveLength(1);
      expect(r.proposalsByReq.data?.items[0]?.id).toBe(nbIds.propPending);
      expect(r.fairnessRules.data?.total).toBe(1);
      expect(r.loads.data?.total).toBe(1);
      expect(r.loadsByWeek.data?.items).toHaveLength(1);
    });
  });

  it("loads requests and assignments for a Northbridge teacher", async () => {
    signInAs({ ...ADMIN, tenantId: nb, userId: USER.nbElena });
    const { result } = renderHook(
      () => ({
        requests: useCoverRequests(),
        request: useCoverRequest(nbIds.reqCovered),
        assignments: useCoverAssignments(nbIds.reqCovered),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const r = result.current;
      expect(r.requests.data?.items).toHaveLength(3);
      expect(r.request.data?.id).toBe(nbIds.reqCovered);
      expect(r.assignments.data?.items).toHaveLength(1);
    });
  });
});
