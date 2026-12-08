import { COVER_IDS, PERSON, ROLE_PROFILES, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useAcceptCoverProposal,
  useAssignCover,
  useCancelCover,
  useCoverAssignments,
  useCoverFairnessRules,
  useCoverLoads,
  useCoverProposals,
  useCoverRequest,
  useCoverRequests,
  useMarkCoverDone,
  useNotifyCover,
  useOverrideCoverProposal,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.useRealTimers();
  resetMockDb();
});

const nb = TENANT.northbridge;
const nbIds = COVER_IDS[nb];
const T = { timeout: 5000 };

const staffId = (personId: string) =>
  ROLE_PROFILES.find((p) => p.personId === personId && p.kind === "staff")!.id;
const nbRobertProfile = staffId(PERSON.nbRobert);
const nbMarcusProfile = staffId(PERSON.nbMarcus);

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
    }, T);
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
    }, T);
  });
});

describe("M51 manager write hooks (L1 online only)", () => {
  it("accepts, notifies, cancels, manually assigns, and refreshes all M51 lists", async () => {
    signInAs({ ...ADMIN, tenantId: nb, userId: USER.nbRobert });
    const { result } = renderHook(
      () => ({
        requests: useCoverRequests(),
        detail: useCoverRequest(nbIds.reqOpen),
        assignments: useCoverAssignments(nbIds.reqOpen),
        proposals: useCoverProposals(nbIds.reqOpen),
        loads: useCoverLoads(),
        accept: useAcceptCoverProposal(),
        notify: useNotifyCover(),
        cancel: useCancelCover(),
        assign: useAssignCover(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => expect(result.current.detail.data?.status).toBe("open"), T);
    const slotId = result.current.detail.data!.periods[0]!.timetableSlotId;

    await act(async () => {
      const decided = await result.current.accept.mutateAsync({
        coverProposalId: nbIds.propPending,
      });
      expect(decided.decision).toBe("accepted");
    });

    await waitFor(() => {
      expect(result.current.detail.data?.status).toBe("covered");
      expect(result.current.proposals.data?.items[0]?.decision).toBe("accepted");
      expect(result.current.assignments.data?.items).toHaveLength(1);
      expect(result.current.requests.data?.items).toContainEqual(
        expect.objectContaining({ id: nbIds.reqOpen, status: "covered" }),
      );
    }, T);

    const assignmentId = result.current.assignments.data!.items[0]!.id;
    await act(async () => {
      const notified = await result.current.notify.mutateAsync({ coverAssignmentId: assignmentId });
      expect(notified.notifiedAt).not.toBeNull();
    });
    await waitFor(
      () => expect(result.current.assignments.data?.items[0]?.notifiedAt).not.toBeNull(),
      T,
    );

    await act(async () => {
      const cancelled = await result.current.cancel.mutateAsync({
        coverAssignmentId: assignmentId,
      });
      expect(cancelled.status).toBe("cancelled");
    });
    await waitFor(() => expect(result.current.detail.data?.status).toBe("open"), T);

    await act(async () => {
      const manual = await result.current.assign.mutateAsync({
        coverRequestId: nbIds.reqOpen,
        timetableSlotId: slotId,
        coverStaffProfileId: nbMarcusProfile,
      });
      expect(manual.source).toBe("manual");
    });
    await waitFor(() => {
      expect(result.current.detail.data?.status).toBe("covered");
      expect(result.current.assignments.data?.items).toHaveLength(2);
    }, T);
  });

  it("overrides online and fails with Connect to save without sending offline", async () => {
    signInAs({ ...ADMIN, tenantId: nb, userId: USER.nbRobert });
    const { result } = renderHook(
      () => ({
        detail: useCoverRequest(nbIds.reqOpen),
        proposals: useCoverProposals(nbIds.reqOpen),
        override: useOverrideCoverProposal(),
        accept: useAcceptCoverProposal(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => expect(result.current.detail.data?.status).toBe("open"), T);

    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const posts = () =>
      fetchSpy.mock.calls.filter(
        ([req, init]) => (init?.method ?? (req instanceof Request ? req.method : null)) === "POST",
      );
    try {
      reachable.mockReturnValue(false);
      await expect(
        result.current.accept.mutateAsync({ coverProposalId: nbIds.propPending }),
      ).rejects.toThrow("Connect to save");
      expect(posts()).toHaveLength(0);

      reachable.mockReturnValue(true);
      await act(async () => {
        const overridden = await result.current.override.mutateAsync({
          coverProposalId: nbIds.propPending,
          input: { chosenStaffProfileId: nbRobertProfile },
        });
        expect(overridden).toMatchObject({
          decision: "overridden",
          chosenStaffProfileId: nbRobertProfile,
        });
      });
      await waitFor(() => {
        expect(result.current.detail.data?.status).toBe("covered");
        expect(result.current.proposals.data?.items[0]?.decision).toBe("overridden");
      }, T);
    } finally {
      fetchSpy.mockRestore();
      reachable.mockRestore();
    }
  });
});

describe("useMarkCoverDone (L2 outbox)", () => {
  it("queues offline without sending and replays once when online", async () => {
    signInAs({ ...ADMIN, tenantId: nb, userId: USER.nbRobert });
    const setup = renderHook(
      () => ({
        detail: useCoverRequest(nbIds.reqOpen),
        assign: useAssignCover(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => expect(setup.result.current.detail.data?.status).toBe("open"), T);
    const slotId = setup.result.current.detail.data!.periods[0]!.timetableSlotId;
    let assignmentId = "";
    await act(async () => {
      const created = await setup.result.current.assign.mutateAsync({
        coverRequestId: nbIds.reqOpen,
        timetableSlotId: slotId,
        coverStaffProfileId: nbMarcusProfile,
      });
      assignmentId = created.id;
    });
    setup.unmount();

    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const posts = () =>
      fetchSpy.mock.calls.filter(
        ([req, init]) => (init?.method ?? (req instanceof Request ? req.method : null)) === "POST",
      );
    try {
      signInAs({ ...ADMIN, tenantId: nb, userId: USER.nbMarcus });
      const { result } = renderHook(
        () => ({
          assignments: useCoverAssignments(nbIds.reqOpen),
          markDone: useMarkCoverDone(),
        }),
        { wrapper: wrapper({ db: freshDb() }) },
      );
      await waitFor(
        () =>
          expect(
            result.current.assignments.data?.items.find((a) => a.id === assignmentId)?.status,
          ).toBe("assigned"),
        T,
      );

      reachable.mockReturnValue(false);
      await act(async () => {
        expect(
          await result.current.markDone.mutateAsync({ coverAssignmentId: assignmentId }),
        ).toMatchObject({ queued: true });
      });
      expect(posts()).toHaveLength(0);

      reachable.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(() => {
        const row = result.current.assignments.data?.items.find((a) => a.id === assignmentId);
        expect(row?.status).toBe("done");
      }, T);
      expect(posts()).toHaveLength(1);
    } finally {
      fetchSpy.mockRestore();
      reachable.mockRestore();
    }
  });
});
