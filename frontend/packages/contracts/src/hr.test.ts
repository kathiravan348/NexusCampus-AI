import { describe, expect, it } from "vitest";
import {
  EmploymentStatusInputSchema,
  OnboardingTaskSchema,
  PositionSchema,
  PositionStatusInputSchema,
  StaffEmploymentSchema,
  type OnboardingTask,
  type Position,
  type StaffEmployment,
} from "./hr";

const openPosition: Position = {
  id: "pos_k12_math",
  tenantId: "ten_riverside",
  institutionId: "inst_riverside",
  campusId: "camp_riverside_main",
  code: "TCH-MATH-01",
  title: "Mathematics Teacher",
  department: "Mathematics",
  employmentType: "permanent",
  headcount: 4,
  filledCount: 3,
  status: "open",
  createdAt: "2026-04-01T09:00:00Z",
  updatedAt: "2026-06-15T10:30:00Z",
};

const frozenPosition: Position = {
  ...openPosition,
  id: "pos_he_visiting",
  tenantId: "ten_northbridge",
  institutionId: "inst_northbridge",
  campusId: null,
  code: "FAC-CS-VIS",
  title: "Visiting Lecturer in Distributed Systems",
  department: "Computer Science",
  employmentType: "visiting",
  headcount: 2,
  filledCount: 2,
  status: "frozen",
};

const closedPosition: Position = {
  ...openPosition,
  id: "pos_sk_trainer",
  tenantId: "ten_harmony",
  institutionId: "inst_harmony",
  campusId: "camp_harmony_east",
  code: "TRN-PT-04",
  title: "Part-Time Piano Trainer",
  department: "Music",
  employmentType: "part_time",
  headcount: 1,
  filledCount: 0,
  status: "closed",
};

const k12Teacher: StaffEmployment = {
  id: "emp_k12_1",
  tenantId: "ten_riverside",
  staffProfileId: "rp_staff_meera",
  positionId: openPosition.id,
  employeeNumber: "RS-2026-014",
  employmentType: "permanent",
  startDate: "2026-06-01",
  endDate: null,
  probationEndsOn: "2026-12-01",
  status: "active",
  leftReason: null,
  lineManagerStaffProfileId: "rp_staff_principal",
  bankAccountLast4: "4821",
  taxIdLast4: "9034",
  createdAt: "2026-05-20T08:00:00Z",
  updatedAt: "2026-06-01T08:00:00Z",
};

const heVisitingLecturer: StaffEmployment = {
  id: "emp_he_1",
  tenantId: "ten_northbridge",
  staffProfileId: "rp_staff_arjun",
  positionId: frozenPosition.id,
  employeeNumber: "NB-VIS-08",
  employmentType: "visiting",
  startDate: "2026-08-15",
  endDate: "2027-05-14",
  probationEndsOn: null,
  status: "active",
  leftReason: null,
  lineManagerStaffProfileId: "rp_staff_dean",
  bankAccountLast4: "7710",
  taxIdLast4: null,
  createdAt: "2026-08-01T10:00:00Z",
  updatedAt: "2026-08-15T10:00:00Z",
};

const skPartTimeTrainer: StaffEmployment = {
  id: "emp_sk_1",
  tenantId: "ten_harmony",
  staffProfileId: "rp_staff_leena",
  positionId: null,
  employeeNumber: "HM-PT-003",
  employmentType: "part_time",
  startDate: "2026-12-10",
  endDate: null,
  probationEndsOn: "2027-03-10",
  status: "onboarding",
  leftReason: null,
  lineManagerStaffProfileId: null,
  bankAccountLast4: null,
  taxIdLast4: null,
  createdAt: "2026-12-01T09:00:00Z",
  updatedAt: "2026-12-01T09:00:00Z",
};

const retiredLeaver: StaffEmployment = {
  id: "emp_k12_ret",
  tenantId: "ten_riverside",
  staffProfileId: "rp_staff_harish",
  positionId: openPosition.id,
  employeeNumber: "RS-2004-002",
  employmentType: "permanent",
  startDate: "2004-06-01",
  endDate: "2026-05-31",
  probationEndsOn: "2004-12-01",
  status: "left",
  leftReason: "retired",
  lineManagerStaffProfileId: "rp_staff_principal",
  bankAccountLast4: "1109",
  taxIdLast4: "5521",
  createdAt: "2024-01-10T07:00:00Z",
  updatedAt: "2026-06-01T12:00:00Z",
};

const doneTask: OnboardingTask = {
  id: "onb_1",
  tenantId: "ten_harmony",
  staffEmploymentId: skPartTimeTrainer.id,
  title: "Verify teaching certificate and ID",
  kind: "document",
  ownerStaffProfileId: "rp_staff_hr",
  dueOn: "2026-12-09",
  doneAt: "2026-12-03T11:15:00Z",
  doneByStaffProfileId: "rp_staff_hr",
  createdAt: "2026-12-01T09:05:00Z",
};

const openTask: OnboardingTask = {
  id: "onb_2",
  tenantId: "ten_harmony",
  staffEmploymentId: skPartTimeTrainer.id,
  title: "Provision campus email and portal account",
  kind: "account",
  ownerStaffProfileId: null,
  dueOn: null,
  doneAt: null,
  doneByStaffProfileId: null,
  createdAt: "2026-12-01T09:05:00Z",
};

describe("PositionSchema", () => {
  it("accepts open, frozen and closed positions", () => {
    expect(PositionSchema.parse(openPosition)).toEqual(openPosition);
    expect(PositionSchema.parse(frozenPosition)).toEqual(frozenPosition);
    expect(PositionSchema.parse(closedPosition)).toEqual(closedPosition);
  });

  it("rejects extra keys", () => {
    expect(() => PositionSchema.parse({ ...openPosition, extra: true })).toThrow();
  });

  it("rejects filledCount above headcount and headcount 0", () => {
    expect(() => PositionSchema.parse({ ...openPosition, filledCount: 5 })).toThrow();
    expect(() => PositionSchema.parse({ ...openPosition, headcount: 0, filledCount: 0 })).toThrow();
    expect(() => PositionSchema.parse({ ...openPosition, headcount: 501 })).toThrow();
    expect(() => PositionSchema.parse({ ...openPosition, filledCount: -1 })).toThrow();
  });

  it("rejects blank department and updatedAt before createdAt", () => {
    expect(() => PositionSchema.parse({ ...openPosition, department: "   " })).toThrow();
    expect(() =>
      PositionSchema.parse({
        ...openPosition,
        createdAt: "2026-06-15T10:30:00Z",
        updatedAt: "2026-06-15T10:29:59Z",
      }),
    ).toThrow();
  });
});

describe("StaffEmploymentSchema", () => {
  it("accepts K12 teacher, HE visiting lecturer, SK part-time trainer and leaver", () => {
    expect(StaffEmploymentSchema.parse(k12Teacher)).toEqual(k12Teacher);
    expect(StaffEmploymentSchema.parse(heVisitingLecturer)).toEqual(heVisitingLecturer);
    expect(StaffEmploymentSchema.parse(skPartTimeTrainer)).toEqual(skPartTimeTrainer);
    expect(StaffEmploymentSchema.parse(retiredLeaver)).toEqual(retiredLeaver);
  });

  it("rejects extra keys", () => {
    expect(() =>
      StaffEmploymentSchema.parse({ ...k12Teacher, fullBankAccount: "123456789012" }),
    ).toThrow();
  });

  it("rejects own profile as line manager", () => {
    expect(() =>
      StaffEmploymentSchema.parse({
        ...k12Teacher,
        lineManagerStaffProfileId: k12Teacher.staffProfileId,
      }),
    ).toThrow();
  });

  it("enforces left status with leftReason and endDate", () => {
    expect(() => StaffEmploymentSchema.parse({ ...retiredLeaver, leftReason: null })).toThrow();
    expect(() => StaffEmploymentSchema.parse({ ...retiredLeaver, endDate: null })).toThrow();
    expect(() => StaffEmploymentSchema.parse({ ...k12Teacher, leftReason: "resigned" })).toThrow();
  });

  it("enforces date ordering for endDate and probationEndsOn", () => {
    expect(() =>
      StaffEmploymentSchema.parse({
        ...heVisitingLecturer,
        probationEndsOn: "2027-05-15",
      }),
    ).toThrow();
    expect(() =>
      StaffEmploymentSchema.parse({
        ...k12Teacher,
        probationEndsOn: "2026-05-31",
      }),
    ).toThrow();
    expect(() =>
      StaffEmploymentSchema.parse({
        ...heVisitingLecturer,
        endDate: "2026-08-14",
      }),
    ).toThrow();
  });

  it("rejects full bank or tax numbers in last-4 fields and invalid employee numbers", () => {
    expect(() =>
      StaffEmploymentSchema.parse({ ...k12Teacher, bankAccountLast4: "123456789012" }),
    ).toThrow();
    expect(() =>
      StaffEmploymentSchema.parse({ ...k12Teacher, taxIdLast4: "ABCDE1234F" }),
    ).toThrow();
    expect(() =>
      StaffEmploymentSchema.parse({ ...k12Teacher, employeeNumber: "rs-2026-014" }),
    ).toThrow();
  });

  it("rejects updatedAt before createdAt", () => {
    expect(() =>
      StaffEmploymentSchema.parse({
        ...k12Teacher,
        createdAt: "2026-06-01T08:00:00Z",
        updatedAt: "2026-05-31T23:59:59Z",
      }),
    ).toThrow();
  });
});

describe("OnboardingTaskSchema", () => {
  it("accepts done and open onboarding tasks", () => {
    expect(OnboardingTaskSchema.parse(doneTask)).toEqual(doneTask);
    expect(OnboardingTaskSchema.parse(openTask)).toEqual(openTask);
  });

  it("rejects extra keys", () => {
    expect(() => OnboardingTaskSchema.parse({ ...openTask, priority: "high" })).toThrow();
  });

  it("enforces doneAt and doneByStaffProfileId pairing and timestamp order", () => {
    expect(() =>
      OnboardingTaskSchema.parse({
        ...openTask,
        doneAt: "2026-12-03T11:15:00Z",
        doneByStaffProfileId: null,
      }),
    ).toThrow();
    expect(() =>
      OnboardingTaskSchema.parse({
        ...openTask,
        doneAt: null,
        doneByStaffProfileId: "rp_staff_hr",
      }),
    ).toThrow();
    expect(() =>
      OnboardingTaskSchema.parse({
        ...doneTask,
        doneAt: "2026-12-01T09:04:59Z",
      }),
    ).toThrow();
  });
});

describe("HR write input schemas", () => {
  it("validates PositionStatusInputSchema", () => {
    for (const status of ["open", "frozen", "closed"] as const) {
      expect(PositionStatusInputSchema.parse({ status })).toEqual({ status });
    }
    for (const row of [{}, { status: "draft" }, { status: "open", extra: 1 }]) {
      expect(() => PositionStatusInputSchema.parse(row)).toThrow();
    }
  });

  it("validates EmploymentStatusInputSchema", () => {
    for (const status of ["onboarding", "active", "on_notice"] as const) {
      expect(
        EmploymentStatusInputSchema.parse({ status, leftReason: null, endDate: null }),
      ).toEqual({ status, leftReason: null, endDate: null });
    }
    expect(
      EmploymentStatusInputSchema.parse({
        status: "left",
        leftReason: "resigned",
        endDate: "2026-12-08",
      }),
    ).toEqual({ status: "left", leftReason: "resigned", endDate: "2026-12-08" });

    const bad = [
      { status: "left", leftReason: null, endDate: "2026-12-08" },
      { status: "left", leftReason: "resigned", endDate: null },
      { status: "left", leftReason: "resigned" },
      { status: "active", leftReason: "resigned", endDate: null },
      { status: "active", leftReason: null, endDate: "2026-12-08" },
      { status: "on_notice", leftReason: null, endDate: "2026-12-31" },
      { status: "left", leftReason: "resigned", endDate: "not-a-date" },
      { status: "active", leftReason: null, endDate: null, extra: true },
    ];
    for (const row of bad) expect(() => EmploymentStatusInputSchema.parse(row)).toThrow();
  });
});
