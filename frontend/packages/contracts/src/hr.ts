import { z } from "zod";
import { AcademicCodeSchema } from "./academics";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";
import { RoleProfileStatusSchema } from "./person";

const notBefore = (from: string, to: string) => Date.parse(to) >= Date.parse(from);
const withinEndDate = (date: string | null, endDate: string | null) =>
  date === null || endDate === null || notBefore(date, endDate);

const timestamps = {
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
};
const validTimestampOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  notBefore(createdAt, updatedAt);
const timestampOrderIssue = {
  message: "updatedAt is before createdAt",
  path: ["updatedAt"],
};

const EmployeeNumberSchema = z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,31}$/, {
  message: "Must be 1–32 uppercase letters, digits or hyphens",
});
const LastFourDigitsSchema = z.string().regex(/^\d{4}$/, { message: "Must be 4 digits" });

export const EmploymentTypeSchema = z.enum([
  "permanent",
  "fixed_term",
  "part_time",
  "visiting",
  "contract",
]);
export type EmploymentType = z.infer<typeof EmploymentTypeSchema>;

export const PositionStatusSchema = z.enum(["open", "frozen", "closed"]);
export type PositionStatus = z.infer<typeof PositionStatusSchema>;

const PositionFields = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  institutionId: IdSchema,
  campusId: IdSchema.nullable(),
  code: AcademicCodeSchema,
  title: NameSchema,
  department: z.string().trim().min(1).max(100),
  employmentType: EmploymentTypeSchema,
  headcount: z.int().min(1).max(500),
  filledCount: z.int().min(0),
  status: PositionStatusSchema,
  ...timestamps,
});

/** An approved staff post in an institution; `filledCount` tracks active employment records. */
export const PositionSchema = PositionFields.refine((p) => p.filledCount <= p.headcount, {
  message: "filledCount exceeds headcount",
  path: ["filledCount"],
}).refine(validTimestampOrder, timestampOrderIssue);
export type Position = z.infer<typeof PositionSchema>;

/** Change a position's status (NEX-416). */
export const PositionStatusInputSchema = PositionFields.pick({ status: true });
export type PositionStatusInput = z.infer<typeof PositionStatusInputSchema>;

/** Create a position, or change one that is not closed (NEX-790). */
export const PositionInputSchema = PositionFields.pick({
  institutionId: true,
  campusId: true,
  code: true,
  title: true,
  department: true,
  employmentType: true,
  headcount: true,
});
export type PositionInput = z.infer<typeof PositionInputSchema>;

export const EmploymentStatusSchema = z.enum(["onboarding", "active", "on_notice", "left"]);
export type EmploymentStatus = z.infer<typeof EmploymentStatusSchema>;

export const LeftReasonSchema = z.enum([
  "resigned",
  "retired",
  "contract_end",
  "dismissed",
  "other",
]);
export type LeftReason = z.infer<typeof LeftReasonSchema>;

const validLeftReason = (e: { status: EmploymentStatus; leftReason: LeftReason | null }) =>
  (e.status === "left") === (e.leftReason !== null);
const leftReasonIssue = {
  message: "leftReason is required iff status is left",
  path: ["leftReason"],
};

const StaffEmploymentFields = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  staffProfileId: IdSchema,
  positionId: IdSchema.nullable(),
  employeeNumber: EmployeeNumberSchema,
  employmentType: EmploymentTypeSchema,
  startDate: IsoDateSchema,
  endDate: IsoDateSchema.nullable(),
  probationEndsOn: IsoDateSchema.nullable(),
  status: EmploymentStatusSchema,
  leftReason: LeftReasonSchema.nullable(),
  lineManagerStaffProfileId: IdSchema.nullable(),
  bankAccountLast4: LastFourDigitsSchema.nullable(),
  taxIdLast4: LastFourDigitsSchema.nullable(),
  ...timestamps,
});

/**
 * Staff employment spine referenced by payroll, leave, appraisal and cover.
 * Full bank, tax and identity numbers never appear in a contract (D140 rule 3); they are entered
 * and sealed only in the build's payroll screens. Server checks: one record per staff profile, the
 * line manager is active staff of the same tenant, and `filledCount` follows active records.
 */
export const StaffEmploymentSchema = StaffEmploymentFields.refine(
  (e) => e.endDate === null || notBefore(e.startDate, e.endDate),
  { message: "endDate is before startDate", path: ["endDate"] },
)
  .refine((e) => e.probationEndsOn === null || notBefore(e.startDate, e.probationEndsOn), {
    message: "probationEndsOn is before startDate",
    path: ["probationEndsOn"],
  })
  .refine((e) => withinEndDate(e.probationEndsOn, e.endDate), {
    message: "probationEndsOn is after endDate",
    path: ["probationEndsOn"],
  })
  .refine(validLeftReason, leftReasonIssue)
  .refine((e) => e.status !== "left" || e.endDate !== null, {
    message: "endDate is required when status is left",
    path: ["endDate"],
  })
  .refine((e) => e.lineManagerStaffProfileId !== e.staffProfileId, {
    message: "lineManagerStaffProfileId cannot equal staffProfileId",
    path: ["lineManagerStaffProfileId"],
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type StaffEmployment = z.infer<typeof StaffEmploymentSchema>;

const RecordFields = StaffEmploymentFields.pick({
  positionId: true,
  employeeNumber: true,
  employmentType: true,
  startDate: true,
  endDate: true,
  probationEndsOn: true,
  lineManagerStaffProfileId: true,
});

function recordDates(
  record: { startDate: string; endDate: string | null; probationEndsOn: string | null },
  ctx: z.RefinementCtx,
) {
  const { startDate, endDate, probationEndsOn } = record;
  if (endDate !== null && !notBefore(startDate, endDate)) {
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "endDate is before startDate" });
  } else if (
    probationEndsOn !== null &&
    !(notBefore(startDate, probationEndsOn) && withinEndDate(probationEndsOn, endDate))
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["probationEndsOn"],
      message: "probationEndsOn is outside the employment",
    });
  }
}

/** Create the employment record of a staff profile (NEX-790). */
export const StaffRecordInputSchema = RecordFields.extend({
  staffProfileId: IdSchema,
  status: z.enum(["onboarding", "active"]),
}).superRefine(recordDates);
export type StaffRecordInput = z.infer<typeof StaffRecordInputSchema>;

/** Change a record; `campusId` moves the staff profile within its institution (NEX-790). */
export const StaffRecordUpdateSchema = RecordFields.extend({
  campusId: IdSchema.nullable(),
}).superRefine(recordDates);
export type StaffRecordUpdate = z.infer<typeof StaffRecordUpdateSchema>;

/** A staff profile with the person's name, for choosing and naming staff in HR (NEX-790). */
export const StaffMemberSchema = z.strictObject({
  staffProfileId: IdSchema,
  name: NameSchema,
  institutionId: IdSchema,
  campusId: IdSchema.nullable(),
  effectiveFrom: IsoDateSchema,
  effectiveTo: IsoDateSchema.nullable(),
  status: RoleProfileStatusSchema,
  staffEmploymentId: IdSchema.nullable(),
});
export type StaffMember = z.infer<typeof StaffMemberSchema>;

/** Change a staff employment's status (NEX-416): reason and endDate required iff `left`. */
export const EmploymentStatusInputSchema = StaffEmploymentFields.pick({
  status: true,
  leftReason: true,
  endDate: true,
})
  .refine(validLeftReason, leftReasonIssue)
  .refine((e) => (e.status === "left") === (e.endDate !== null), {
    message: "endDate is required iff status is left",
    path: ["endDate"],
  });
export type EmploymentStatusInput = z.infer<typeof EmploymentStatusInputSchema>;

export const OnboardingTaskKindSchema = z.enum([
  "document",
  "account",
  "training",
  "equipment",
  "induction",
  "other",
]);
export type OnboardingTaskKind = z.infer<typeof OnboardingTaskKindSchema>;

/** One checklist item for onboarding a new joiner. */
export const OnboardingTaskSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    staffEmploymentId: IdSchema,
    title: z.string().trim().min(1).max(200),
    kind: OnboardingTaskKindSchema,
    ownerStaffProfileId: IdSchema.nullable(),
    dueOn: IsoDateSchema.nullable(),
    doneAt: UtcDateTimeSchema.nullable(),
    doneByStaffProfileId: IdSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .refine((t) => (t.doneAt === null) === (t.doneByStaffProfileId === null), {
    message: "doneAt and doneByStaffProfileId must both be set or both be null",
    path: ["doneByStaffProfileId"],
  })
  .refine((t) => t.doneAt === null || notBefore(t.createdAt, t.doneAt), {
    message: "doneAt is before createdAt",
    path: ["doneAt"],
  });
export type OnboardingTask = z.infer<typeof OnboardingTaskSchema>;
