import type {
  LeaveBalance,
  LeavePolicy,
  LeaveType,
  Shift,
  ShiftAssignment,
  StaffAttendanceDay,
  StaffClockEvent,
  StaffLeaveRequest,
} from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { TENANT } from "./ids";
import { STAGE5_PAY_IDS } from "./ids-stage5-pay";
import { STAFF_EMPLOYMENT } from "./ids-stage5-people";
import { CAMPUSES, CREATED_AT, INSTITUTIONS, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT };
const date = "2026-10-05";
const leaveDate = "2026-10-14";
const decidedAt = "2026-10-09T10:00:00Z";

interface AttendanceExample {
  employee: string;
  firstInAt: string;
  lastOutAt: string;
  leaveStatus: StaffLeaveRequest["status"];
}

const examples = {
  [TENANT.littleSteps]: {
    employee: STAFF_EMPLOYMENT.lsPriya,
    firstInAt: "2026-10-05T03:30:00Z",
    lastOutAt: "2026-10-05T12:30:00Z",
    leaveStatus: "pending",
  },
  [TENANT.riverside]: {
    employee: STAFF_EMPLOYMENT.rvTom,
    firstInAt: "2026-10-05T08:00:00Z",
    lastOutAt: "2026-10-05T17:00:00Z",
    leaveStatus: "approved",
  },
  [TENANT.northbridge]: {
    employee: STAFF_EMPLOYMENT.nbElena,
    firstInAt: "2026-10-06T02:00:00Z",
    lastOutAt: "2026-10-06T10:00:00Z",
    leaveStatus: "rejected",
  },
  [TENANT.apex]: {
    employee: STAFF_EMPLOYMENT.axMeena,
    firstInAt: "2026-10-05T03:30:00Z",
    lastOutAt: "2026-10-05T12:30:00Z",
    leaveStatus: "cancelled",
  },
  [TENANT.harmony]: {
    employee: STAFF_EMPLOYMENT.hmDaniel,
    firstInAt: "2026-10-05T01:00:00Z",
    lastOutAt: "2026-10-05T10:00:00Z",
    leaveStatus: "approved",
  },
} satisfies Record<keyof typeof STAGE5_PAY_IDS, AttendanceExample>;

const attendance = INSTITUTIONS.map((institution) => {
  const { tenantId } = institution;
  const ids = STAGE5_PAY_IDS[tenantId];
  const example = examples[tenantId];
  const employment = STAFF_EMPLOYMENTS.find(
    (row) => row.id === example.employee && row.tenantId === tenantId,
  );
  if (!employment) throw new Error(`Missing demo employment ${example.employee}`);

  return {
    institution,
    ids,
    example,
    employment,
    overnight: tenantId === TENANT.northbridge,
    sensitive: tenantId === TENANT.harmony,
  };
});

export const SHIFTS: readonly Shift[] = attendance.map(({ institution, ids, overnight }) => ({
  id: ids.shift,
  tenantId: institution.tenantId,
  institutionId: institution.id,
  campusId: CAMPUSES.find((campus) => campus.institutionId === institution.id)?.id ?? null,
  name: overnight ? "Night shift" : "Day shift",
  startsAt: overnight ? "22:00" : "09:00",
  endsAt: overnight ? "06:00" : "18:00",
  breakMinutes: overnight ? 30 : 60,
  graceMinutes: 10,
  weekdays: [1, 2, 3, 4, 5],
  ...stamps,
}));

export const SHIFT_ASSIGNMENTS: readonly ShiftAssignment[] = attendance.map(
  ({ ids, employment }) => ({
    id: ids.assignment,
    tenantId: employment.tenantId,
    staffProfileId: employment.staffProfileId,
    shiftId: ids.shift,
    effectiveFrom: date,
    effectiveTo: null,
  }),
);

export const STAFF_CLOCK_EVENTS: readonly StaffClockEvent[] = attendance.flatMap(
  ({ ids, employment, example, overnight }) => [
    {
      id: ids.clockIn,
      tenantId: employment.tenantId,
      staffProfileId: employment.staffProfileId,
      clientId: ids.clockInClient,
      kind: "in",
      at: example.firstInAt,
      method: "app",
      deviceId: null,
      recordedByStaffProfileId: null,
      manualReason: null,
      geofence: "inside",
      createdAt: CREATED_AT,
    },
    {
      id: ids.clockOut,
      tenantId: employment.tenantId,
      staffProfileId: employment.staffProfileId,
      clientId: ids.clockOutClient,
      kind: "out",
      at: example.lastOutAt,
      method: overnight ? "manual" : "app",
      deviceId: null,
      recordedByStaffProfileId: overnight ? employment.lineManagerStaffProfileId : null,
      manualReason: overnight ? "Shift supervisor recorded a missed clock-out." : null,
      geofence: overnight ? "not_checked" : "inside",
      createdAt: CREATED_AT,
    },
  ],
);

export const STAFF_ATTENDANCE_DAYS: readonly StaffAttendanceDay[] = attendance.map(
  ({ ids, employment, example, overnight }) => ({
    tenantId: employment.tenantId,
    staffProfileId: employment.staffProfileId,
    shiftId: ids.shift,
    date,
    status: "present",
    firstInAt: example.firstInAt,
    lastOutAt: example.lastOutAt,
    workedMinutes: overnight ? 450 : 480,
    lateMinutes: 0,
  }),
);

export const LEAVE_TYPES: readonly LeaveType[] = attendance.map(
  ({ ids, institution, sensitive }) => ({
    id: ids.leaveType,
    tenantId: institution.tenantId,
    code: sensitive ? "PERSONAL" : "ANNUAL",
    name: sensitive ? "Personal leave" : "Annual leave",
    paid: true,
    requiresDocument: sensitive,
    sensitive,
    halfDayAllowed: true,
    active: true,
    ...stamps,
  }),
);

export const LEAVE_POLICIES: readonly LeavePolicy[] = attendance.map(({ ids, employment }) => ({
  id: ids.leavePolicy,
  tenantId: employment.tenantId,
  leaveTypeId: ids.leaveType,
  employmentTypes: [employment.employmentType],
  accrual: "annual_grant",
  daysPerYear: 12.5,
  carryForwardMax: 2,
  effectiveFrom: employment.startDate,
}));

export const STAFF_LEAVE_REQUESTS: readonly StaffLeaveRequest[] = attendance.map(
  ({ ids, employment, example, sensitive }) => {
    const status = example.leaveStatus;
    const decided = status === "approved" || status === "rejected";
    return {
      id: ids.leaveRequest,
      tenantId: employment.tenantId,
      staffProfileId: employment.staffProfileId,
      leaveTypeId: ids.leaveType,
      from: leaveDate,
      to: leaveDate,
      halfDay: "first_half",
      days: 0.5,
      reason: sensitive ? "Personal appointment." : "Planned time off.",
      coverNeeded: false,
      document: sensitive
        ? {
            fileName: "demo-supporting-document.pdf",
            sizeBytes: 2048,
            sha256: "bf69c649d3d2e5744b9a92e49dc9135dba273da425b9d321766542ad68cc7d5a",
          }
        : null,
      status,
      decidedByStaffProfileId: decided ? employment.lineManagerStaffProfileId : null,
      decidedAt: decided ? decidedAt : null,
      decisionNote: status === "rejected" ? "Please choose a date with shift cover." : null,
      ...stamps,
    };
  },
);

export const LEAVE_BALANCES: readonly LeaveBalance[] = STAFF_LEAVE_REQUESTS.map((request) => {
  const granted = 12.5;
  const taken = request.status === "approved" ? request.days : 0;
  const pending = request.status === "pending" ? request.days : 0;
  return {
    tenantId: request.tenantId,
    staffProfileId: request.staffProfileId,
    leaveTypeId: request.leaveTypeId,
    year: 2026,
    granted,
    carriedForward: 0,
    taken,
    pending,
    available: granted - taken - pending,
  };
});
