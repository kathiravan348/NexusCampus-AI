import { PERSON, ROLE_PROFILES, STAGE5_PAY_IDS, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useLeaveBalances,
  useLeavePolicies,
  useLeaveTypes,
  useShiftAssignments,
  useShifts,
  useStaffAttendanceDays,
  useStaffClockEvents,
  useStaffLeaveRequest,
  useStaffLeaveRequests,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

const rvTomProfile = ROLE_PROFILES.find(
  (p) => p.personId === PERSON.rvTom && p.kind === "staff",
)?.id;
if (!rvTomProfile) throw new Error("Missing Riverside Tom staff profile");

const rvLeaveId = STAGE5_PAY_IDS[TENANT.riverside].leaveRequest;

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
    });
  });
});
