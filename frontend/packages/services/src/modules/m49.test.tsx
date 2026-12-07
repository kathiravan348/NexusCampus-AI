import type { StaffClockEventInput, StaffLeaveRequestInput } from "@nexus/contracts";
import { PERSON, ROLE_PROFILES, STAGE5_PAY_IDS, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useApplyLeave,
  useCancelLeave,
  useDecideLeave,
  useLeaveBalances,
  useLeavePolicies,
  useLeaveTypes,
  useRecordClockEvent,
  useShiftAssignments,
  useShifts,
  useStaffAttendanceDays,
  useStaffClockEvents,
  useStaffLeaveRequest,
  useStaffLeaveRequests,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.useRealTimers();
  resetMockDb();
});

const rvTomProfile = ROLE_PROFILES.find(
  (p) => p.personId === PERSON.rvTom && p.kind === "staff",
)?.id;
if (!rvTomProfile) throw new Error("Missing Riverside Tom staff profile");

const rvLeaveId = STAGE5_PAY_IDS[TENANT.riverside].leaveRequest;
const rvLeaveType = STAGE5_PAY_IDS[TENANT.riverside].leaveType;
const T = { timeout: 5000 };

describe("M49 hooks", () => {
  it("loads shifts, attendance and leave endpoints for Riverside admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        shifts: useShifts(),
        assignments: useShiftAssignments(),
        assignmentsByStaff: useShiftAssignments(rvTomProfile),
        clockEvents: useStaffClockEvents(),
        clockEventsByStaff: useStaffClockEvents(rvTomProfile),
        attendanceDays: useStaffAttendanceDays(),
        attendanceDaysByStaff: useStaffAttendanceDays(rvTomProfile),
        leaveTypes: useLeaveTypes(),
        leavePolicies: useLeavePolicies(),
        leaveBalances: useLeaveBalances(),
        leaveBalancesByStaff: useLeaveBalances(rvTomProfile),
        leaveRequests: useStaffLeaveRequests(),
        leaveRequestsByStaff: useStaffLeaveRequests(rvTomProfile),
        leaveRequest: useStaffLeaveRequest(rvLeaveId),
        noLeaveRequest: useStaffLeaveRequest(null),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.shifts.data?.total).toBe(1);
        expect(r.assignments.data?.total).toBe(1);
        expect(r.assignmentsByStaff.data?.items).toHaveLength(1);
        expect(r.clockEvents.data?.total).toBe(2);
        expect(r.clockEventsByStaff.data?.items).toHaveLength(2);
        expect(r.attendanceDays.data?.total).toBe(1);
        expect(r.attendanceDaysByStaff.data?.items).toHaveLength(1);
        expect(r.leaveTypes.data?.total).toBe(1);
        expect(r.leavePolicies.data?.total).toBe(1);
        expect(r.leaveBalances.data?.total).toBe(1);
        expect(r.leaveBalancesByStaff.data?.items).toHaveLength(1);
        expect(r.leaveRequests.data?.total).toBe(1);
        expect(r.leaveRequestsByStaff.data?.items).toHaveLength(1);
        expect(r.leaveRequest.data?.id).toBe(rvLeaveId);
        expect(r.noLeaveRequest.fetchStatus).toBe("idle");
      },
      { timeout: 5000 },
    );
  });

  it("loads only own M49 records for a Riverside teacher", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvTom });
    const { result } = renderHook(
      () => ({
        clockEvents: useStaffClockEvents(),
        attendanceDays: useStaffAttendanceDays(),
        leaveBalances: useLeaveBalances(),
        leaveRequest: useStaffLeaveRequest(rvLeaveId),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const r = result.current;
      expect(r.clockEvents.data?.items).toHaveLength(2);
      expect(r.attendanceDays.data?.items).toHaveLength(1);
      expect(r.leaveBalances.data?.items).toHaveLength(1);
      expect(r.leaveRequest.data?.staffProfileId).toBe(rvTomProfile);
    }, T);
  });
});

function clockInput(): StaffClockEventInput {
  return {
    clientId: globalThis.crypto.randomUUID(),
    kind: "in",
    at: "2026-12-08T08:00:00Z",
    method: "app",
    deviceId: null,
  };
}

function leaveInput(patch: Partial<StaffLeaveRequestInput> = {}): StaffLeaveRequestInput {
  return {
    leaveTypeId: rvLeaveType,
    from: "2026-11-16",
    to: "2026-11-17",
    halfDay: "none",
    reason: "Planned break.",
    coverNeeded: false,
    ...patch,
  };
}

describe("useRecordClockEvent (L2 outbox)", () => {
  it("sends online and refreshes clock events and attendance days", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T08:05:00Z"));
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvTom });
    const input = clockInput();
    const { result } = renderHook(
      () => ({
        clockEvents: useStaffClockEvents(),
        attendanceDays: useStaffAttendanceDays(),
        record: useRecordClockEvent(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => expect(result.current.clockEvents.data?.items).toHaveLength(2), T);

    await act(async () => {
      expect(await result.current.record.mutateAsync(input)).toMatchObject({
        queued: false,
        data: { clientId: input.clientId, staffProfileId: rvTomProfile },
      });
    });

    await waitFor(() => {
      expect(result.current.clockEvents.data?.items).toContainEqual(
        expect.objectContaining({ clientId: input.clientId }),
      );
    }, T);
  });

  it("queues offline without sending and replays once when online", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T08:05:00Z"));
    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    const requests = vi.spyOn(globalThis, "fetch");
    const posts = () =>
      requests.mock.calls.filter(
        ([request, options]) =>
          (options?.method ?? (request instanceof Request ? request.method : null)) === "POST",
      );
    try {
      signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvTom });
      const input = clockInput();
      const { result } = renderHook(
        () => ({
          clockEvents: useStaffClockEvents(),
          record: useRecordClockEvent(),
        }),
        { wrapper: wrapper({ db: freshDb() }) },
      );
      await waitFor(() => expect(result.current.clockEvents.isSuccess).toBe(true), T);

      reachable.mockReturnValue(false);
      await act(async () => {
        expect(await result.current.record.mutateAsync(input)).toMatchObject({ queued: true });
      });
      expect(posts()).toHaveLength(0);

      reachable.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(() => {
        const rows = result.current.clockEvents.data?.items ?? [];
        expect(rows.filter((r) => r.clientId === input.clientId)).toHaveLength(1);
      }, T);
      expect(posts()).toHaveLength(1);
    } finally {
      requests.mockRestore();
      reachable.mockRestore();
    }
  });
});

describe("M49 leave write hooks (L1 online only)", () => {
  it("applies, cancels, and refreshes leave lists, detail and balances", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvTom });
    const { result, rerender } = renderHook(
      ({ id }: { id: string | null }) => ({
        requests: useStaffLeaveRequests(),
        detail: useStaffLeaveRequest(id),
        balances: useLeaveBalances(),
        apply: useApplyLeave(),
        cancel: useCancelLeave(),
      }),
      { initialProps: { id: null as string | null }, wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => expect(result.current.balances.data?.items[0]?.pending).toBe(0), T);

    let createdId = "";
    await act(async () => {
      const created = await result.current.apply.mutateAsync(leaveInput());
      createdId = created.id;
      expect(created.status).toBe("pending");
    });
    rerender({ id: createdId });

    await waitFor(() => {
      expect(result.current.requests.data?.items).toContainEqual(
        expect.objectContaining({ id: createdId, status: "pending" }),
      );
      expect(result.current.detail.data?.status).toBe("pending");
      expect(result.current.balances.data?.items[0]?.pending).toBe(2);
    }, T);

    await act(async () => {
      const cancelled = await result.current.cancel.mutateAsync({ leaveRequestId: createdId });
      expect(cancelled.status).toBe("cancelled");
    });

    await waitFor(() => {
      expect(result.current.balances.data?.items[0]?.pending).toBe(0);
      expect(result.current.detail.data?.status).toBe("cancelled");
    }, T);
  });

  it("approves another staff member's pending leave and refreshes queries", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvTom });
    const tomHook = renderHook(() => useApplyLeave(), { wrapper: wrapper({ db: freshDb() }) });
    let pendingId = "";
    await act(async () => {
      const created = await tomHook.result.current.mutateAsync(
        leaveInput({ from: "2026-11-23", to: "2026-11-23" }),
      );
      pendingId = created.id;
    });

    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        requests: useStaffLeaveRequests(rvTomProfile),
        detail: useStaffLeaveRequest(pendingId),
        balances: useLeaveBalances(rvTomProfile),
        decide: useDecideLeave(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => expect(result.current.detail.data?.status).toBe("pending"), T);
    const takenBefore = result.current.balances.data?.items[0]?.taken ?? 0;

    await act(async () => {
      const approved = await result.current.decide.mutateAsync({
        leaveRequestId: pendingId,
        input: { decision: "approved", note: null },
      });
      expect(approved.status).toBe("approved");
    });

    await waitFor(() => {
      expect(result.current.detail.data?.status).toBe("approved");
      expect(result.current.balances.data?.items[0]?.taken).toBe(takenBefore + 1);
      expect(result.current.requests.data?.items).toContainEqual(
        expect.objectContaining({ id: pendingId, status: "approved" }),
      );
    }, T);
  });
});
