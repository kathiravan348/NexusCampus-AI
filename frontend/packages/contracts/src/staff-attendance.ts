import { z } from "zod";
import { AcademicCodeSchema } from "./academics";
import { LeaveRequestStatusSchema } from "./attendance";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";
import { EmploymentTypeSchema } from "./hr";

const timestamps = {
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
};

function sortableInstant(value: string) {
  // UTC timestamps can omit seconds or include fractions finer than milliseconds.
  const [time = "", fraction = ""] = value.slice(0, -1).split(".");
  return `${time.padEnd(19, ":00")}.${fraction.replace(/0+$/, "")}`;
}

function timestampsInOrder({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) {
  return sortableInstant(updatedAt) >= sortableInstant(createdAt);
}

const timestampIssue = {
  message: "updatedAt is before createdAt",
  path: ["updatedAt"],
};

const ClockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** An end time earlier than the start time falls on the following day. */
export const ShiftSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    campusId: IdSchema.nullable(),
    name: NameSchema,
    startsAt: ClockTimeSchema,
    endsAt: ClockTimeSchema,
    breakMinutes: z.int().min(0).max(240),
    graceMinutes: z.int().min(0).max(60),
    weekdays: z.array(z.int().min(1).max(7)).min(1).max(7),
    ...timestamps,
  })
  .refine((shift) => shift.endsAt !== shift.startsAt, {
    message: "endsAt must differ from startsAt",
    path: ["endsAt"],
  })
  .refine((shift) => new Set(shift.weekdays).size === shift.weekdays.length, {
    message: "weekdays must be unique",
    path: ["weekdays"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type Shift = z.infer<typeof ShiftSchema>;

export const ShiftAssignmentSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    staffProfileId: IdSchema,
    shiftId: IdSchema,
    effectiveFrom: IsoDateSchema,
    effectiveTo: IsoDateSchema.nullable(),
  })
  .refine(
    (assignment) =>
      assignment.effectiveTo === null || assignment.effectiveTo >= assignment.effectiveFrom,
    { message: "effectiveTo is before effectiveFrom", path: ["effectiveTo"] },
  );
export type ShiftAssignment = z.infer<typeof ShiftAssignmentSchema>;

const ClockMethodSchema = z.enum(["app", "kiosk_qr", "nfc", "manual"]);

export const StaffClockEventInputSchema = z.strictObject({
  clientId: z.uuid(),
  kind: z.enum(["in", "out"]),
  at: UtcDateTimeSchema,
  method: ClockMethodSchema.exclude(["manual"]),
  deviceId: IdSchema.nullable(),
});
export type StaffClockEventInput = z.infer<typeof StaffClockEventInputSchema>;

/** L2 outbox event. Geofence stores only the result (V-7). */
export const StaffClockEventSchema = StaffClockEventInputSchema.extend({
  id: IdSchema,
  tenantId: IdSchema,
  staffProfileId: IdSchema,
  method: ClockMethodSchema,
  recordedByStaffProfileId: IdSchema.nullable(),
  manualReason: z.string().trim().min(1).max(300).nullable(),
  geofence: z.enum(["inside", "outside", "not_checked"]),
  createdAt: UtcDateTimeSchema,
})
  .refine((event) => (event.recordedByStaffProfileId !== null) === (event.method === "manual"), {
    message: "recordedByStaffProfileId is set iff method is manual",
    path: ["recordedByStaffProfileId"],
  })
  .refine((event) => (event.manualReason !== null) === (event.method === "manual"), {
    message: "manualReason is set iff method is manual",
    path: ["manualReason"],
  });
export type StaffClockEvent = z.infer<typeof StaffClockEventSchema>;

/** Computed daily attendance, read only. */
export const StaffAttendanceDaySchema = z
  .strictObject({
    tenantId: IdSchema,
    staffProfileId: IdSchema,
    date: IsoDateSchema,
    shiftId: IdSchema.nullable(),
    status: z.enum(["present", "late", "half_day", "absent", "on_leave", "holiday", "weekly_off"]),
    firstInAt: UtcDateTimeSchema.nullable(),
    lastOutAt: UtcDateTimeSchema.nullable(),
    workedMinutes: z.int().min(0).max(1440),
    lateMinutes: z.int().min(0),
  })
  .refine(
    (day) =>
      day.firstInAt === null ||
      day.lastOutAt === null ||
      sortableInstant(day.lastOutAt) >= sortableInstant(day.firstInAt),
    { message: "lastOutAt is before firstInAt", path: ["lastOutAt"] },
  )
  .refine((day) => day.lateMinutes === 0 || day.status === "late", {
    message: "lateMinutes can be positive only when status is late",
    path: ["lateMinutes"],
  });
export type StaffAttendanceDay = z.infer<typeof StaffAttendanceDaySchema>;

export const LeaveTypeSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    code: AcademicCodeSchema,
    name: NameSchema,
    paid: z.boolean(),
    requiresDocument: z.boolean(),
    /** The approver and HR alone may see the reason for this leave type when true. */
    sensitive: z.boolean(),
    halfDayAllowed: z.boolean(),
    active: z.boolean(),
    ...timestamps,
  })
  .refine(timestampsInOrder, timestampIssue);
export type LeaveType = z.infer<typeof LeaveTypeSchema>;

const HalfDayCountSchema = z.number().multipleOf(0.5);
const NonnegativeHalfDayCountSchema = HalfDayCountSchema.min(0);
const PolicyDayCountSchema = NonnegativeHalfDayCountSchema.max(365);

export const LeavePolicySchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    leaveTypeId: IdSchema,
    employmentTypes: z.array(EmploymentTypeSchema).min(1).max(5),
    accrual: z.enum(["annual_grant", "monthly"]),
    daysPerYear: PolicyDayCountSchema,
    carryForwardMax: PolicyDayCountSchema,
    effectiveFrom: IsoDateSchema,
  })
  .refine((policy) => new Set(policy.employmentTypes).size === policy.employmentTypes.length, {
    message: "employmentTypes must be unique",
    path: ["employmentTypes"],
  });
export type LeavePolicy = z.infer<typeof LeavePolicySchema>;

export const LeaveBalanceSchema = z
  .strictObject({
    tenantId: IdSchema,
    staffProfileId: IdSchema,
    leaveTypeId: IdSchema,
    year: z.int().min(2000).max(2100),
    granted: NonnegativeHalfDayCountSchema,
    carriedForward: NonnegativeHalfDayCountSchema,
    taken: NonnegativeHalfDayCountSchema,
    pending: NonnegativeHalfDayCountSchema,
    available: HalfDayCountSchema,
  })
  .refine(
    (balance) =>
      balance.available ===
      balance.granted + balance.carriedForward - balance.taken - balance.pending,
    {
      message: "available must equal granted plus carriedForward minus taken and pending",
      path: ["available"],
    },
  );
export type LeaveBalance = z.infer<typeof LeaveBalanceSchema>;

const StaffLeaveRequestFieldsSchema = z.strictObject({
  leaveTypeId: IdSchema,
  from: IsoDateSchema,
  to: IsoDateSchema,
  halfDay: z.enum(["none", "first_half", "second_half"]),
  /** Personal data. Never log it. Seal it at build (V-2, V-7). */
  reason: z.string().trim().min(1).max(500).nullable(),
  coverNeeded: z.boolean(),
});

function datesInOrder({ from, to }: { from: string; to: string }) {
  return to >= from;
}

function validHalfDay({ from, to, halfDay }: z.infer<typeof StaffLeaveRequestFieldsSchema>) {
  return halfDay === "none" || from === to;
}

const dateOrderIssue = { message: "to is before from", path: ["to"] };
const halfDayIssue = { message: "Half-day leave must be on one date", path: ["halfDay"] };

export const StaffLeaveRequestInputSchema = StaffLeaveRequestFieldsSchema.refine(
  datesInOrder,
  dateOrderIssue,
).refine(validHalfDay, halfDayIssue);
export type StaffLeaveRequestInput = z.infer<typeof StaffLeaveRequestInputSchema>;

/** File metadata only (D126): no storage key or URL. */
const LeaveDocumentSchema = z.strictObject({
  fileName: z.string().trim().min(1).max(255),
  sizeBytes: z
    .int()
    .min(1)
    .max(10 * 1024 * 1024),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

function isDecidedLeave(status: z.infer<typeof LeaveRequestStatusSchema>) {
  return status === "approved" || status === "rejected";
}

/** The server checks days, balance, overlaps, approver (line manager or HR) and the required document. */
export const StaffLeaveRequestSchema = StaffLeaveRequestFieldsSchema.extend({
  id: IdSchema,
  tenantId: IdSchema,
  staffProfileId: IdSchema,
  days: HalfDayCountSchema.min(0.5).max(365),
  document: LeaveDocumentSchema.nullable(),
  status: LeaveRequestStatusSchema,
  decidedByStaffProfileId: IdSchema.nullable(),
  decidedAt: UtcDateTimeSchema.nullable(),
  decisionNote: z.string().trim().max(500).nullable(),
  ...timestamps,
})
  .refine(datesInOrder, dateOrderIssue)
  .refine(validHalfDay, halfDayIssue)
  .refine(
    (request) => (request.decidedByStaffProfileId !== null) === isDecidedLeave(request.status),
    {
      message: "decidedByStaffProfileId is set iff status is approved or rejected",
      path: ["decidedByStaffProfileId"],
    },
  )
  .refine((request) => (request.decidedAt !== null) === isDecidedLeave(request.status), {
    message: "decidedAt is set iff status is approved or rejected",
    path: ["decidedAt"],
  })
  .refine((request) => request.status !== "rejected" || Boolean(request.decisionNote), {
    message: "decisionNote is required when status is rejected",
    path: ["decisionNote"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type StaffLeaveRequest = z.infer<typeof StaffLeaveRequestSchema>;

export const LeaveDecisionInputSchema = z
  .strictObject({
    decision: z.enum(["approved", "rejected"]),
    /** Personal data. Never log it. Seal it at build (V-2, V-7). */
    note: z.string().trim().min(1).max(500).nullable(),
  })
  .refine((input) => input.decision !== "rejected" || input.note !== null, {
    message: "note is required when decision is rejected",
    path: ["note"],
  });
export type LeaveDecisionInput = z.infer<typeof LeaveDecisionInputSchema>;
