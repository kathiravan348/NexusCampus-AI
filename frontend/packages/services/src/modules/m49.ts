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
  type LeaveDecisionInput,
  type StaffClockEvent,
  type StaffClockEventInput,
  type StaffLeaveRequest,
  type StaffLeaveRequestInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import type { PageAsked } from "../pages";
import { NO_PERSIST, useScopedQuery, useServices } from "../query";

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

/** Shifts of one person, or of everyone the viewer may see with `null`. */
export function useShiftAssignments(staffProfileId: string | null = null, enabled = true) {
  const query = staffProfileId === null ? all : { ...all, staffProfileId };
  return useScopedQuery(
    (s) => queryKeys.m49.shiftAssignments(s, staffProfileId),
    (c, signal) => c.get("/shift-assignments", ShiftAssignmentPage, query, { signal }),
    enabled,
  );
}

/** Clock events of one person, the newest first, a page at a time. */
export function useStaffClockEvents(staffProfileId: string | null, page: PageAsked) {
  return useScopedQuery(
    (s) => queryKeys.m49.staffClockEvents(s, staffProfileId, page),
    (c, signal) =>
      c.get("/staff-clock-events", StaffClockEventPage, { ...page, staffProfileId }, { signal }),
    staffProfileId !== null,
    undefined,
    { keepPrevious: true },
  );
}

/** Attendance days of one person, the newest first, a page at a time. */
export function useStaffAttendanceDays(staffProfileId: string | null, page: PageAsked) {
  return useScopedQuery(
    (s) => queryKeys.m49.staffAttendanceDays(s, staffProfileId, page),
    (c, signal) =>
      c.get(
        "/staff-attendance-days",
        StaffAttendanceDayPage,
        { ...page, staffProfileId },
        { signal },
      ),
    staffProfileId !== null,
    undefined,
    { keepPrevious: true },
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

export function useLeaveBalances(staffProfileId: string | null = null, enabled = true) {
  const query = staffProfileId === null ? all : { ...all, staffProfileId };
  return useScopedQuery(
    (s) => queryKeys.m49.leaveBalances(s, staffProfileId),
    (c, signal) => c.get("/leave-balances", LeaveBalancePage, query, { signal }),
    enabled,
  );
}

/** Leave requests of one person, the latest leave first, a page at a time. */
export function useStaffLeaveRequests(staffProfileId: string | null, page: PageAsked) {
  return useScopedQuery(
    (s) => queryKeys.m49.staffLeaveRequests(s, staffProfileId, page),
    (c, signal) =>
      c.get(
        "/staff-leave-requests",
        StaffLeaveRequestPage,
        { ...page, staffProfileId },
        { signal },
      ),
    staffProfileId !== null,
    undefined,
    { keepPrevious: true },
  );
}

/** Requests of all staff that wait for a decision, the next to begin first. Their reasons never stay on the device. */
export function useLeaveToDecide(page: PageAsked) {
  return useScopedQuery(
    (s) => queryKeys.m49.leaveToDecide(s, page),
    (c, signal) =>
      c.get(
        "/staff-leave-requests",
        StaffLeaveRequestPage,
        { ...page, status: "pending" },
        { signal },
      ),
    true,
    NO_PERSIST,
    { keepPrevious: true },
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

const enc = encodeURIComponent;
const noBody = () => undefined;

const clockPrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m49.staffClockEvents(s, null, null).slice(0, -2),
  queryKeys.m49.staffAttendanceDays(s, null, null).slice(0, -2),
];

const leavePrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m49.staffLeaveRequests(s, null, null).slice(0, -3),
  queryKeys.m49.leaveBalances(s, null).slice(0, -1),
];

const decisionPrefixes = (s: KeyScope): readonly QueryKey[] => [
  ...leavePrefixes(s),
  queryKeys.m49.staffAttendanceDays(s, null, null).slice(0, -2),
];

/** Records a staff clock-in or clock-out event via the L2 outbox (M49, NEX-419). */
export function useRecordClockEvent() {
  const { scope } = useServices();
  const qc = useQueryClient();

  return useOutboxMutation<StaffClockEventInput, StaffClockEvent>({
    moduleId: "M49",
    operation: "clock.record",
    mergeRule: "append-only",
    send: async (client, body, idempotencyKey) => {
      const event = await client.send("POST", "/staff-clock-events", body, StaffClockEventSchema, {
        headers: idempotencyHeaders(idempotencyKey),
      });
      if (scope) {
        await Promise.all(
          clockPrefixes(scope).map((queryKey) => qc.invalidateQueries({ queryKey })),
        );
      }
      return event;
    },
  });
}

/** M49 leave writes (NEX-419, D164): online only (L1), a new `Idempotency-Key` per call. */
function useM49LeaveWrite<Input, Result>(
  path: (input: Input) => string,
  body: (input: Input) => unknown,
  schema: Parser<Result>,
  invalidateKeys: (scope: KeyScope) => readonly QueryKey[],
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: Input) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const result = await client.send("POST", path(input), body(input), schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all(
        invalidateKeys(scope).map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
      return result;
    },
  });
}

export function useApplyLeave() {
  return useM49LeaveWrite<StaffLeaveRequestInput, StaffLeaveRequest>(
    () => "/staff-leave-requests",
    (input) => input,
    StaffLeaveRequestSchema,
    leavePrefixes,
  );
}

export function useCancelLeave() {
  return useM49LeaveWrite<{ leaveRequestId: string }, StaffLeaveRequest>(
    ({ leaveRequestId }) => `/staff-leave-requests/${enc(leaveRequestId)}/cancel`,
    noBody,
    StaffLeaveRequestSchema,
    leavePrefixes,
  );
}

export function useDecideLeave() {
  return useM49LeaveWrite<{ leaveRequestId: string; input: LeaveDecisionInput }, StaffLeaveRequest>(
    ({ leaveRequestId }) => `/staff-leave-requests/${enc(leaveRequestId)}/decision`,
    ({ input }) => input,
    StaffLeaveRequestSchema,
    decisionPrefixes,
  );
}
