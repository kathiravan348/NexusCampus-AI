import {
  LeaveBalanceSchema,
  LeavePolicySchema,
  LeaveTypeSchema,
  PAGE_SIZE_MAX,
  ShiftAssignmentSchema,
  ShiftSchema,
  StaffAttendanceDaySchema,
  StaffClockEventSchema,
  StaffLeaveRequestSchema,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const ShiftPage = pageSchema(ShiftSchema);
const ShiftAssignmentPage = pageSchema(ShiftAssignmentSchema);
const StaffClockEventPage = pageSchema(StaffClockEventSchema);
const StaffAttendanceDayPage = pageSchema(StaffAttendanceDaySchema);
const LeaveTypePage = pageSchema(LeaveTypeSchema);
const LeavePolicyPage = pageSchema(LeavePolicySchema);
const LeaveBalancePage = pageSchema(LeaveBalanceSchema);
const StaffLeaveRequestPage = pageSchema(StaffLeaveRequestSchema);

export function useShifts() {
  return useScopedQuery(
    (s) => queryKeys.m49.shifts(s),
    (c, signal) => c.get("/shifts", ShiftPage, all, { signal }),
  );
}

export function useShiftAssignments(staffProfileId: string | null = null) {
  const query = staffProfileId === null ? all : { ...all, staffProfileId };
  return useScopedQuery(
    (s) => queryKeys.m49.shiftAssignments(s, staffProfileId),
    (c, signal) => c.get("/shift-assignments", ShiftAssignmentPage, query, { signal }),
  );
}

export function useStaffClockEvents(staffProfileId: string | null = null) {
  const query = staffProfileId === null ? all : { ...all, staffProfileId };
  return useScopedQuery(
    (s) => queryKeys.m49.staffClockEvents(s, staffProfileId),
    (c, signal) => c.get("/staff-clock-events", StaffClockEventPage, query, { signal }),
  );
}

export function useStaffAttendanceDays(staffProfileId: string | null = null) {
  const query = staffProfileId === null ? all : { ...all, staffProfileId };
  return useScopedQuery(
    (s) => queryKeys.m49.staffAttendanceDays(s, staffProfileId),
    (c, signal) => c.get("/staff-attendance-days", StaffAttendanceDayPage, query, { signal }),
  );
}

export function useLeaveTypes() {
  return useScopedQuery(
    (s) => queryKeys.m49.leaveTypes(s),
    (c, signal) => c.get("/leave-types", LeaveTypePage, all, { signal }),
  );
}

export function useLeavePolicies() {
  return useScopedQuery(
    (s) => queryKeys.m49.leavePolicies(s),
    (c, signal) => c.get("/leave-policies", LeavePolicyPage, all, { signal }),
  );
}

export function useLeaveBalances(staffProfileId: string | null = null) {
  const query = staffProfileId === null ? all : { ...all, staffProfileId };
  return useScopedQuery(
    (s) => queryKeys.m49.leaveBalances(s, staffProfileId),
    (c, signal) => c.get("/leave-balances", LeaveBalancePage, query, { signal }),
  );
}

export function useStaffLeaveRequests(staffProfileId: string | null = null) {
  const query = staffProfileId === null ? all : { ...all, staffProfileId };
  return useScopedQuery(
    (s) => queryKeys.m49.staffLeaveRequests(s, staffProfileId),
    (c, signal) => c.get("/staff-leave-requests", StaffLeaveRequestPage, query, { signal }),
  );
}

export function useStaffLeaveRequest(leaveRequestId: string | null) {
  const path = `/staff-leave-requests/${encodeURIComponent(leaveRequestId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m49.staffLeaveRequest(s, leaveRequestId),
    (c, signal) => c.get(path, StaffLeaveRequestSchema, undefined, { signal }),
    leaveRequestId !== null,
  );
}
