import * as C from "@nexus/contracts";
import { expect, it } from "vitest";
import { ACADEMIC_CALENDARS } from "./calendars";
import { STAFF_EMPLOYMENTS } from "./hr";
import * as O from "./payroll-outputs";
import * as P from "./payroll";
import { ROLE_PROFILES } from "./role-profiles";
import * as A from "./staff-attendance";
import { CAMPUSES, CREATED_AT, DEMO_TENANTS, INSTITUTIONS, UPDATED_AT } from "./tenants";

type Fixture = { id?: string; tenantId?: string };
type Parser = { safeParse(value: unknown): { error?: unknown } };

const sets: [string, Parser, readonly Fixture[]][] = [
  ["shifts", C.ShiftSchema, A.SHIFTS],
  ["shift assignments", C.ShiftAssignmentSchema, A.SHIFT_ASSIGNMENTS],
  ["staff clock events", C.StaffClockEventSchema, A.STAFF_CLOCK_EVENTS],
  ["staff attendance days", C.StaffAttendanceDaySchema, A.STAFF_ATTENDANCE_DAYS],
  ["leave types", C.LeaveTypeSchema, A.LEAVE_TYPES],
  ["leave policies", C.LeavePolicySchema, A.LEAVE_POLICIES],
  ["leave balances", C.LeaveBalanceSchema, A.LEAVE_BALANCES],
  ["staff leave requests", C.StaffLeaveRequestSchema, A.STAFF_LEAVE_REQUESTS],
  ["payroll rule packs", C.PayrollRulePackSchema, P.PAYROLL_RULE_PACKS],
  ["salary structures", C.SalaryStructureSchema, P.SALARY_STRUCTURES],
  ["pay runs", C.PayRunSchema, P.PAY_RUNS],
  ["payslips", C.PayslipSchema, P.PAYSLIPS],
  ["statutory filings", C.StatutoryFilingSchema, O.STATUTORY_FILINGS],
  ["bank payment files", C.BankPaymentFileSchema, O.BANK_PAYMENT_FILES],
  ["payroll anomaly flags", C.PayrollAnomalyFlagSchema, O.PAYROLL_ANOMALY_FLAGS],
];

const tenantIds = new Set(DEMO_TENANTS.map(({ tenantId }) => tenantId));
const staff = ROLE_PROFILES.filter(({ kind }) => kind === "staff");

function ref<T extends { id: string; tenantId: string }>(
  rows: readonly T[],
  id: string,
  tenantId: string,
): T {
  const row = rows.find((candidate) => candidate.id === id && candidate.tenantId === tenantId);
  if (!row) throw new Error(`Missing fixture reference ${id} in ${tenantId}`);
  return row;
}

function staffRef(id: string | null, tenantId: string) {
  if (id === null) return;
  ref(staff, id, tenantId);
  expect(
    STAFF_EMPLOYMENTS.some(
      (employment) => employment.staffProfileId === id && employment.tenantId === tenantId,
    ),
  ).toBe(true);
}

function checkPack(id: string, country: string) {
  const pack = P.PAYROLL_RULE_PACKS.find((row) => row.id === id);
  if (!pack) throw new Error(`Missing demo rule pack ${id}`);
  expect(pack.countryCode).toBe(country);
  expect(pack.demo).toBe(true);
  return pack;
}

function unique(keys: readonly string[]) {
  expect(new Set(keys).size).toBe(keys.length);
}

function scalars(value: unknown, key = ""): [string, string | number][] {
  if (typeof value === "string" || typeof value === "number") return [[key, value]];
  if (Array.isArray(value)) return value.flatMap((item) => scalars(item, key));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, item]) => scalars(item, k));
  }
  return [];
}

it.each(sets)("%s parse, have unique ids and cover their demo tenants", (name, schema, rows) => {
  expect(rows.length).toBeGreaterThan(0);
  unique(rows.flatMap(({ id }) => (id === undefined ? [] : [id])));
  for (const row of rows) expect(schema.safeParse(row).error, row.id ?? name).toBeUndefined();
  if (schema !== C.PayrollRulePackSchema) {
    expect(new Set(rows.map(({ tenantId }) => tenantId))).toEqual(tenantIds);
  }
});

it("covers the leave, pay run and output lifecycle states", () => {
  expect(new Set(A.STAFF_LEAVE_REQUESTS.map(({ status }) => status))).toEqual(
    new Set(C.StaffLeaveRequestSchema.shape.status.options),
  );
  expect(new Set(P.PAY_RUNS.map(({ status }) => status))).toEqual(
    new Set(C.PayRunSchema.shape.status.options),
  );
  expect(new Set(O.STATUTORY_FILINGS.map(({ status }) => status))).toEqual(
    new Set(C.StatutoryFilingSchema.shape.status.options),
  );
  expect(new Set(O.BANK_PAYMENT_FILES.map(({ status }) => status))).toEqual(
    new Set(C.BankPaymentFileSchema.shape.status.options),
  );
  expect(new Set(O.PAYROLL_ANOMALY_FLAGS.map(({ resolution }) => resolution))).toEqual(
    new Set(C.PayrollAnomalyFlagSchema.shape.resolution.options),
  );
});

it("links shifts and clock events to staff employments within the tenant", () => {
  expect(A.SHIFTS.filter(({ startsAt, endsAt }) => endsAt < startsAt)).toHaveLength(1);
  expect(A.STAFF_CLOCK_EVENTS.filter(({ method }) => method === "manual")).toHaveLength(1);
  unique(A.STAFF_CLOCK_EVENTS.map(({ clientId }) => clientId));
  unique(A.STAFF_ATTENDANCE_DAYS.map((day) => `${day.tenantId}:${day.staffProfileId}:${day.date}`));
  for (const shift of A.SHIFTS) {
    ref(INSTITUTIONS, shift.institutionId, shift.tenantId);
    if (shift.campusId) {
      expect(ref(CAMPUSES, shift.campusId, shift.tenantId).institutionId).toBe(shift.institutionId);
    }
  }
  for (const assignment of A.SHIFT_ASSIGNMENTS) {
    staffRef(assignment.staffProfileId, assignment.tenantId);
    ref(A.SHIFTS, assignment.shiftId, assignment.tenantId);
  }
  for (const event of A.STAFF_CLOCK_EVENTS) {
    staffRef(event.staffProfileId, event.tenantId);
    staffRef(event.recordedByStaffProfileId, event.tenantId);
  }
  for (const day of A.STAFF_ATTENDANCE_DAYS) {
    const { tenantId, staffProfileId, shiftId } = day;
    staffRef(staffProfileId, tenantId);
    if (shiftId) ref(A.SHIFTS, shiftId, tenantId);
    const events = A.STAFF_CLOCK_EVENTS.filter(
      (event) => event.tenantId === tenantId && event.staffProfileId === staffProfileId,
    );
    expect(events.find(({ kind }) => kind === "in")?.at).toBe(day.firstInAt);
    expect(events.find(({ kind }) => kind === "out")?.at).toBe(day.lastOutAt);
  }
});

it("links leave policies, requests, decisions and balances", () => {
  expect(A.LEAVE_TYPES.filter(({ sensitive }) => sensitive)).toHaveLength(1);
  for (const policy of A.LEAVE_POLICIES) ref(A.LEAVE_TYPES, policy.leaveTypeId, policy.tenantId);
  unique(
    A.LEAVE_BALANCES.map(
      (row) => `${row.tenantId}:${row.staffProfileId}:${row.leaveTypeId}:${row.year}`,
    ),
  );
  for (const balance of A.LEAVE_BALANCES) {
    staffRef(balance.staffProfileId, balance.tenantId);
    ref(A.LEAVE_TYPES, balance.leaveTypeId, balance.tenantId);
  }
  for (const request of A.STAFF_LEAVE_REQUESTS) {
    staffRef(request.staffProfileId, request.tenantId);
    staffRef(request.decidedByStaffProfileId, request.tenantId);
    const type = ref(A.LEAVE_TYPES, request.leaveTypeId, request.tenantId);
    if (type.requiresDocument) expect(request.document).not.toBeNull();
    if (type.sensitive) expect(request.reason).toBe("Personal appointment.");
  }
});

it("uses one demo rule pack per country and links salary structures to employments", () => {
  const countries = P.PAYROLL_RULE_PACKS.map(({ countryCode }) => countryCode);
  unique(countries);
  expect(new Set(countries)).toEqual(new Set(INSTITUTIONS.map(({ locale }) => locale.country)));

  for (const structure of P.SALARY_STRUCTURES) {
    const employment = ref(STAFF_EMPLOYMENTS, structure.staffEmploymentId, structure.tenantId);
    const profile = ref(staff, employment.staffProfileId, structure.tenantId);
    const { locale } = ref(INSTITUTIONS, profile.institutionId, structure.tenantId);
    const pack = checkPack(structure.rulePackId, locale.country);
    expect(structure.currency).toBe(locale.currency);
    expect(structure.effectiveFrom >= pack.effectiveFrom).toBe(true);
    expect(structure.lines.some(({ amount }) => amount !== undefined)).toBe(true);
    expect(structure.lines.some(({ percent }) => percent !== undefined)).toBe(true);
    for (const line of structure.lines) {
      expect(pack.components.find(({ code }) => code === line.componentCode)?.basis).toBe(
        line.amount === undefined ? "percent_of_basic" : "fixed",
      );
    }
  }
});

it("reconciles pay runs, payslips, salary components and currencies", () => {
  unique(P.PAYSLIPS.map(({ payRunId, staffEmploymentId }) => `${payRunId}:${staffEmploymentId}`));
  for (const run of P.PAY_RUNS) {
    const { locale } = ref(INSTITUTIONS, run.institutionId, run.tenantId);
    staffRef(run.approvedByStaffProfileId, run.tenantId);
    expect(run.currency).toBe(locale.currency);
    const end = new Date(`${run.periodEnd}T00:00:00Z`);
    const nextDay = new Date(end.getTime());
    nextDay.setUTCDate(end.getUTCDate() + 1);
    expect(run.periodStart).toBe(`${run.periodEnd.slice(0, 7)}-01`);
    expect(nextDay.getUTCDate()).toBe(1);
    expect(run.netTotal).toBe(run.grossTotal - run.deductionTotal);
    const slips = P.PAYSLIPS.filter(({ payRunId }) => payRunId === run.id);
    if (run.status !== "paid") {
      expect(slips).toHaveLength(0);
      continue;
    }
    expect(slips.length).toBeGreaterThan(0);
    expect(slips).toHaveLength(run.staffCount);
    expect(slips.reduce((sum, slip) => sum + slip.gross, 0)).toBe(run.grossTotal);
    expect(slips.reduce((sum, slip) => sum + slip.deductions, 0)).toBe(run.deductionTotal);
    expect(slips.reduce((sum, slip) => sum + slip.net, 0)).toBe(run.netTotal);
  }

  for (const slip of P.PAYSLIPS) {
    const run = ref(P.PAY_RUNS, slip.payRunId, slip.tenantId);
    const employment = ref(STAFF_EMPLOYMENTS, slip.staffEmploymentId, slip.tenantId);
    const profile = ref(staff, employment.staffProfileId, slip.tenantId);
    expect(profile.institutionId).toBe(run.institutionId);
    expect(employment.startDate <= run.periodStart).toBe(true);
    expect(employment.endDate === null || employment.endDate >= run.periodEnd).toBe(true);
    expect(slip.currency).toBe(run.currency);
    expect(slip.bankAccountLast4).toBe(employment.bankAccountLast4);
    expect(slip.net).toBe(slip.gross - slip.deductions);
    const structure = P.SALARY_STRUCTURES.find(
      (row) => row.staffEmploymentId === employment.id && row.tenantId === slip.tenantId,
    );
    if (!structure) throw new Error(`Missing salary structure for ${employment.id}`);
    for (const line of slip.lines) {
      const salary = structure.lines.find((row) => row.componentCode === line.componentCode);
      expect(line.amount).toBe(salary?.amount ?? (slip.gross * (salary?.percent ?? 0)) / 100);
    }
  }
});

it("links statutory filings, bank metadata and AI suggestions within each tenant", () => {
  for (const filing of O.STATUTORY_FILINGS) {
    const { tenantId, institutionId } = filing;
    const { locale } = ref(INSTITUTIONS, institutionId, tenantId);
    checkPack(filing.rulePackId, locale.country);
    expect(filing.countryCode).toBe(locale.country);
    staffRef(filing.submittedByStaffProfileId, tenantId);
    for (const payRunId of filing.payRunIds) {
      const run = ref(P.PAY_RUNS, payRunId, tenantId);
      expect(run.institutionId).toBe(institutionId);
      expect(run.periodStart >= filing.periodStart && run.periodEnd <= filing.periodEnd).toBe(true);
    }
  }
  for (const file of O.BANK_PAYMENT_FILES) {
    const run = ref(P.PAY_RUNS, file.payRunId, file.tenantId);
    staffRef(file.downloadedByStaffProfileId, file.tenantId);
    expect(file.providerKey).toBe("demo");
    expect(file.currency).toBe(run.currency);
    expect(file.lineCount).toBe(run.staffCount);
    expect(file.totalAmount).toBe(run.netTotal);
  }
  for (const flag of O.PAYROLL_ANOMALY_FLAGS) {
    ref(P.PAY_RUNS, flag.payRunId, flag.tenantId);
    staffRef(flag.resolvedByStaffProfileId, flag.tenantId);
    if (flag.payslipId) {
      expect(ref(P.PAYSLIPS, flag.payslipId, flag.tenantId).payRunId).toBe(flag.payRunId);
    }
    for (const { field, detail } of flag.reasons) {
      expect(Object.keys(C.PayslipSchema.shape)).toContain(field);
      expect(detail).toContain(field);
      expect(detail).not.toMatch(/\d/);
    }
  }
});

it("keeps business dates within the tenant's demo calendar", () => {
  for (const [, , rows] of sets) {
    for (const row of rows) {
      if (!row.tenantId) continue;
      const calendar = ACADEMIC_CALENDARS.find(({ tenantId }) => tenantId === row.tenantId);
      if (!calendar) throw new Error(`Missing calendar for ${row.tenantId}`);
      for (const [, value] of scalars(row)) {
        if (
          typeof value !== "string" ||
          !/^\d{4}-\d{2}-\d{2}(T|$)/.test(value) ||
          value === CREATED_AT ||
          value === UPDATED_AT
        ) {
          continue;
        }
        const day = value.slice(0, 10);
        expect(day >= calendar.startsOn && day <= calendar.endsOn, `${row.tenantId}: ${day}`).toBe(
          true,
        );
      }
    }
  }
});

it("contains no URLs, full bank or tax identifiers, or coordinates", () => {
  const opaqueKeys = new Set(["clientId", "sha256"]);
  const files: string[] = [];
  for (const [, , rows] of sets) {
    for (const [key, value] of scalars(rows)) {
      expect(key).not.toMatch(/^(coordinates?|lat|latitude|lon|lng|longitude|bankAccount|taxId)$/i);
      if (typeof value !== "string") continue;
      expect(value).not.toMatch(/(?:[a-z][a-z\d+.-]*:\/\/|www\.)/i);
      expect(value).not.toMatch(/-?\d{1,3}\.\d+\s*[,/]\s*-?\d{1,3}\.\d+/);
      const date = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}Z)?$/.test(value);
      if (!opaqueKeys.has(key) && !date) expect(value).not.toMatch(/\d(?:[ -]?\d){4,}/);
      if (key === "file") files.push(value);
    }
  }
  unique(files);
});
