import { describe, expect, it } from "vitest";
import {
  LeaveBalanceSchema,
  LeaveDecisionInputSchema,
  LeavePolicySchema,
  LeaveTypeSchema,
  ShiftAssignmentSchema,
  ShiftSchema,
  StaffAttendanceDaySchema,
  StaffClockEventInputSchema,
  StaffClockEventSchema,
  StaffLeaveRequestInputSchema,
  StaffLeaveRequestSchema,
} from "./index";

const tenantId = "tenant-demo";
const staffProfileId = "staff-demo";
const leaveTypeId = "leave-demo";
const date = "2026-12-07";
const nextDate = "2026-12-08";
const at = `${date}T08:00:00Z`;
const lastOutAt = `${date}T16:00:00Z`;
const timestamps = { createdAt: at, updatedAt: at };

const shift = {
  id: "shift-demo",
  tenantId,
  institutionId: "institution-demo",
  campusId: null,
  name: "Day shift",
  startsAt: "08:00",
  endsAt: "16:00",
  breakMinutes: 30,
  graceMinutes: 10,
  weekdays: [1, 2, 3, 4, 5],
  ...timestamps,
};

describe("staff shifts", () => {
  it("accepts day shifts and overnight shifts", () => {
    expect(ShiftSchema.parse(shift)).toEqual(shift);
    expect(ShiftSchema.safeParse({ ...shift, startsAt: "22:00", endsAt: "06:00" }).success).toBe(
      true,
    );
  });

  it.each([
    { endsAt: shift.startsAt },
    { startsAt: "24:00" },
    { endsAt: "16:00:00" },
    { weekdays: [8] },
    { weekdays: [1, 1] },
    { weekdays: [] },
    { breakMinutes: 241 },
    { graceMinutes: 61 },
    { createdAt: `${date}T08:00:00.0001Z` },
    { extra: true },
  ])("rejects invalid shift fields %j", (change) => {
    expect(ShiftSchema.safeParse({ ...shift, ...change }).success).toBe(false);
  });

  it("accepts open-ended and same-day assignments and rejects inverted dates", () => {
    const assignment = {
      id: "shift-assignment-demo",
      tenantId,
      staffProfileId,
      shiftId: shift.id,
      effectiveFrom: nextDate,
      effectiveTo: null,
    };
    expect(ShiftAssignmentSchema.parse(assignment)).toEqual(assignment);
    expect(ShiftAssignmentSchema.safeParse({ ...assignment, effectiveTo: nextDate }).success).toBe(
      true,
    );
    expect(ShiftAssignmentSchema.safeParse({ ...assignment, effectiveTo: date }).success).toBe(
      false,
    );
  });
});

const clockInput = {
  clientId: "123e4567-e89b-42d3-a456-426614174000",
  kind: "in",
  at,
  method: "app",
  deviceId: null,
};
const clockEvent = {
  ...clockInput,
  id: "clock-demo",
  tenantId,
  staffProfileId,
  recordedByStaffProfileId: null,
  manualReason: null,
  geofence: "not_checked",
  createdAt: at,
};
const manualClockEvent = {
  ...clockEvent,
  method: "manual",
  recordedByStaffProfileId: "staff-recorder-demo",
  manualReason: "Corrected missed clock-in",
};

describe("staff clock events", () => {
  it.each(["app", "kiosk_qr", "nfc"])("accepts %s events and inputs", (method) => {
    const input = { ...clockInput, method };
    const event = { ...clockEvent, method };
    expect(StaffClockEventInputSchema.parse(input)).toEqual(input);
    expect(StaffClockEventSchema.parse(event)).toEqual(event);
  });

  it("accepts a complete manual event and rejects manual methods and server fields in inputs", () => {
    expect(StaffClockEventSchema.parse(manualClockEvent)).toEqual(manualClockEvent);
    expect(StaffClockEventInputSchema.safeParse({ ...clockInput, method: "manual" }).success).toBe(
      false,
    );
    expect(StaffClockEventInputSchema.safeParse(clockEvent).success).toBe(false);
  });

  it.each([{ manualReason: null }, { manualReason: " " }, { recordedByStaffProfileId: null }])(
    "rejects incomplete manual metadata %j",
    (change) => {
      expect(StaffClockEventSchema.safeParse({ ...manualClockEvent, ...change }).success).toBe(
        false,
      );
    },
  );

  it.each([
    { clientId: "invalid" },
    { manualReason: "Correction" },
    { recordedByStaffProfileId: "staff-recorder-demo" },
    { coordinates: [0, 0] },
    { photo: "capture" },
    { biometric: "capture" },
  ])("rejects invalid event fields %j", (change) => {
    expect(StaffClockEventSchema.safeParse({ ...clockEvent, ...change }).success).toBe(false);
  });
});

const attendanceDay = {
  tenantId,
  staffProfileId,
  date,
  shiftId: shift.id,
  status: "present",
  firstInAt: at,
  lastOutAt,
  workedMinutes: 450,
  lateMinutes: 0,
};

describe("staff attendance days", () => {
  it.each([
    ["present", at, lastOutAt, 450, 0],
    ["late", `${date}T08:15:00Z`, lastOutAt, 435, 15],
    ["half_day", at, `${date}T12:00:00Z`, 240, 0],
    ["absent", null, null, 0, 0],
    ["on_leave", null, null, 0, 0],
    ["holiday", null, null, 0, 0],
    ["weekly_off", null, null, 0, 0],
  ])("accepts a %s day", (status, firstInAt, lastOutAt, workedMinutes, lateMinutes) => {
    const day = { ...attendanceDay, status, firstInAt, lastOutAt, workedMinutes, lateMinutes };
    expect(StaffAttendanceDaySchema.parse(day)).toEqual(day);
  });

  it.each([{ lateMinutes: 1 }, { lastOutAt: `${date}T07:59:59Z` }, { workedMinutes: 1441 }])(
    "rejects invalid attendance fields %j",
    (change) => {
      expect(StaffAttendanceDaySchema.safeParse({ ...attendanceDay, ...change }).success).toBe(
        false,
      );
    },
  );
});

const leaveType = {
  id: leaveTypeId,
  tenantId,
  code: "ANNUAL",
  name: "Annual leave",
  paid: true,
  requiresDocument: false,
  sensitive: false,
  halfDayAllowed: true,
  active: true,
  ...timestamps,
};
const leavePolicy = {
  id: "leave-policy-demo",
  tenantId,
  leaveTypeId,
  employmentTypes: ["permanent", "fixed_term"],
  accrual: "annual_grant",
  daysPerYear: 24,
  carryForwardMax: 5.5,
  effectiveFrom: date,
};
const balance = {
  tenantId,
  staffProfileId,
  leaveTypeId,
  year: 2026,
  granted: 24,
  carriedForward: 2.5,
  taken: 20,
  pending: 1,
  available: 5.5,
};

describe("leave types, policies and balances", () => {
  it("accepts normal and sensitive leave types", () => {
    expect(LeaveTypeSchema.parse(leaveType)).toEqual(leaveType);
    const sensitive = { ...leaveType, code: "MEDICAL", name: "Medical leave", sensitive: true };
    expect(LeaveTypeSchema.parse(sensitive)).toEqual(sensitive);
  });

  it("accepts valid policy increments and unique employment types", () => {
    expect(LeavePolicySchema.parse(leavePolicy)).toEqual(leavePolicy);
    expect(LeavePolicySchema.safeParse({ ...leavePolicy, daysPerYear: 1.25 }).success).toBe(false);
    const duplicate = { ...leavePolicy, employmentTypes: ["permanent", "permanent"] };
    expect(LeavePolicySchema.safeParse(duplicate).success).toBe(false);
  });

  it("accepts exact balances including deficits and rejects incorrect totals", () => {
    expect(LeaveBalanceSchema.parse(balance)).toEqual(balance);
    const deficit = { ...balance, pending: 7, available: -0.5 };
    expect(LeaveBalanceSchema.parse(deficit)).toEqual(deficit);
    expect(LeaveBalanceSchema.safeParse({ ...balance, available: 6 }).success).toBe(false);
  });
});

const document = { fileName: "support.pdf", sizeBytes: 10 * 1024 * 1024, sha256: "a".repeat(64) };
const leaveInput = {
  leaveTypeId,
  from: date,
  to: nextDate,
  halfDay: "none",
  reason: null,
  coverNeeded: true,
};
const leaveRequest = {
  ...leaveInput,
  id: "request-demo",
  tenantId,
  staffProfileId,
  days: 2,
  document,
  ...timestamps,
};
const approver = "staff-approver-demo";
const decision = { decidedAt: at, decidedByStaffProfileId: approver, decisionNote: null };
const undecided = { decidedAt: null, decidedByStaffProfileId: null, decisionNote: null };
const approved = { ...leaveRequest, ...decision, status: "approved" };
const rejected = {
  ...leaveRequest,
  ...decision,
  status: "rejected",
  decisionNote: "Dates unavailable",
};

describe("staff leave requests", () => {
  it.each([
    { ...leaveRequest, ...undecided, status: "pending" },
    approved,
    rejected,
    { ...leaveRequest, ...undecided, status: "cancelled" },
  ])("accepts $status multi-day and half-day requests", (request) => {
    expect(StaffLeaveRequestSchema.parse(request)).toEqual(request);
    const halfDay = { ...request, to: date, halfDay: "first_half", days: 0.5, document: null };
    expect(StaffLeaveRequestSchema.parse(halfDay)).toEqual(halfDay);
  });

  it.each([
    { halfDay: "first_half" },
    { from: nextDate, to: date },
    { days: 1.25 },
    { decidedByStaffProfileId: null },
    { decidedAt: null },
    { status: "pending" },
    { status: "rejected", decisionNote: null },
    { document: { ...document, sizeBytes: document.sizeBytes + 1 } },
    { document: { ...document, sizeBytes: 0 } },
    { document: { ...document, fileName: "a".repeat(256) } },
    { document: { ...document, sha256: "invalid" } },
    { document: { ...document, storageKey: "file-key" } },
  ])("rejects invalid request fields %j", (change) => {
    expect(StaffLeaveRequestSchema.safeParse({ ...approved, ...change }).success).toBe(false);
  });

  it("accepts only valid input fields and dates", () => {
    expect(StaffLeaveRequestInputSchema.parse(leaveInput)).toEqual(leaveInput);
    const halfDay = { ...leaveInput, to: date, halfDay: "second_half" };
    expect(StaffLeaveRequestInputSchema.parse(halfDay)).toEqual(halfDay);
    const twoDays = { ...halfDay, to: nextDate };
    expect(StaffLeaveRequestInputSchema.safeParse(twoDays).success).toBe(false);
    expect(StaffLeaveRequestInputSchema.safeParse(approved).success).toBe(false);
  });

  it("validates leave decision inputs strictly", () => {
    const ok = { decision: "approved", note: null };
    expect(LeaveDecisionInputSchema.parse(ok)).toEqual(ok);
    const rej = { decision: "rejected", note: "  Need cover  " };
    expect(LeaveDecisionInputSchema.parse(rej)).toEqual({
      decision: "rejected",
      note: "Need cover",
    });
    for (const bad of [
      { decision: "rejected", note: null },
      { decision: "rejected", note: "   " },
      { decision: "approved", note: "" },
      { decision: "approved", note: "a".repeat(501) },
      { decision: "pending", note: "ok" },
      { decision: "approved", note: null, extra: true },
    ]) {
      expect(LeaveDecisionInputSchema.safeParse(bad).success).toBe(false);
    }
  });
});
