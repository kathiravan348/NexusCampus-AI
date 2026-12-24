import { z } from "zod";
import { IdSchema, NameSchema, UtcDateTimeSchema } from "./common";

/** Academic codes are unique per institution (checked by the server). */
export const AcademicCodeSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/);
export type AcademicCode = z.infer<typeof AcademicCodeSchema>;

const timestamps = {
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
};
const validTimestampOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  Date.parse(updatedAt) >= Date.parse(createdAt);
const timestampOrderIssue = {
  message: "updatedAt is before createdAt",
  path: ["updatedAt"],
};

export const ProgramKindSchema = z.enum([
  "early_years",
  "school_stage",
  "degree",
  "diploma",
  "certificate",
  "course",
  "batch_program",
]);
export type ProgramKind = z.infer<typeof ProgramKindSchema>;

export const ProgramSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    code: AcademicCodeSchema,
    name: NameSchema,
    kind: ProgramKindSchema,
    /** Null for a rolling course. */
    durationYears: z.int().min(1).max(10).nullable(),
    active: z.boolean(),
    ...timestamps,
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type Program = z.infer<typeof ProgramSchema>;

/** A grade, year or semester level within a program. */
export const YearLevelSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  programId: IdSchema,
  code: AcademicCodeSchema,
  name: NameSchema,
  order: z.int().min(1),
});
export type YearLevel = z.infer<typeof YearLevelSchema>;

/** One year level as it is saved with its program; `id` is null for a new one. */
export const YearLevelInputSchema = YearLevelSchema.pick({ code: true, name: true }).extend({
  id: IdSchema.nullable(),
});
export type YearLevelInput = z.infer<typeof YearLevelInputSchema>;

/** Reports each code that an earlier row already has; capital letters make no difference. */
function uniqueCodes(rows: readonly { code: string }[], ctx: z.RefinementCtx, path: string) {
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    const code = row.code.toLowerCase();
    if (seen.has(code)) {
      ctx.addIssue({ code: "custom", path: [path, index, "code"], message: "Code is used twice" });
    }
    seen.add(code);
  });
}

const programInputFields = {
  code: AcademicCodeSchema,
  name: NameSchema,
  kind: ProgramKindSchema,
  durationYears: ProgramSchema.shape.durationYears,
  active: z.boolean(),
};

/**
 * Creates or replaces a program with all its year levels, in their order (NEX-789). Each existing level is either in
 * `levels` or named in `removedLevelIds`; otherwise the server refuses, so an outdated list never removes a level.
 */
export const ProgramInputSchema = z
  .strictObject({
    institutionId: IdSchema,
    ...programInputFields,
    levels: z.array(YearLevelInputSchema).max(30),
    removedLevelIds: z.array(IdSchema).max(30),
  })
  .superRefine((input, ctx) => uniqueCodes(input.levels, ctx, "levels"));
export type ProgramInput = z.infer<typeof ProgramInputSchema>;

export const ClassGroupKindSchema = z.enum(["section", "batch", "cohort", "group"]);
export type ClassGroupKind = z.infer<typeof ClassGroupKindSchema>;

const classGroupInputFields = {
  campusId: IdSchema.nullable(),
  /** AcademicCalendar id. */
  academicYearId: IdSchema,
  programId: IdSchema,
  /** A batch can run without a year level. */
  yearLevelId: IdSchema.nullable(),
  kind: ClassGroupKindSchema,
  code: AcademicCodeSchema,
  name: NameSchema,
  capacity: z.int().min(1).max(2000).nullable(),
  homeroomStaffProfileId: IdSchema.nullable(),
};

/** Input for creating a class group; id, tenant, institution and timestamps are server-set. */
export const ClassGroupInputSchema = z.strictObject(classGroupInputFields);
export type ClassGroupInput = z.infer<typeof ClassGroupInputSchema>;

/** The server checks that the year level, when set, belongs to the program. */
export const ClassGroupSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    ...classGroupInputFields,
    ...timestamps,
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type ClassGroup = z.infer<typeof ClassGroupSchema>;

export const SubjectKindSchema = z.enum([
  "core",
  "elective",
  "language",
  "activity",
  "lab",
  "project",
]);
export type SubjectKind = z.infer<typeof SubjectKindSchema>;

export const SubjectSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    code: AcademicCodeSchema,
    name: NameSchema,
    kind: SubjectKindSchema,
    credits: z.number().min(0).max(60).multipleOf(0.5).nullable(),
    active: z.boolean(),
    ...timestamps,
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type Subject = z.infer<typeof SubjectSchema>;

export const SubjectInputSchema = z.strictObject({
  institutionId: IdSchema,
  code: AcademicCodeSchema,
  name: NameSchema,
  kind: SubjectKindSchema,
  credits: SubjectSchema.shape.credits,
  active: z.boolean(),
});
export type SubjectInput = z.infer<typeof SubjectInputSchema>;

/** Programs and subjects added in one step, all or none, such as a starter template (NEX-789). */
export const StructureInputSchema = z
  .strictObject({
    institutionId: IdSchema,
    programs: z
      .array(
        z
          .strictObject({
            code: AcademicCodeSchema,
            name: NameSchema,
            kind: ProgramKindSchema,
            durationYears: programInputFields.durationYears,
            levels: z.array(YearLevelSchema.pick({ code: true, name: true })).max(30),
          })
          .superRefine((program, ctx) => uniqueCodes(program.levels, ctx, "levels")),
      )
      .max(20),
    subjects: z
      .array(SubjectInputSchema.pick({ code: true, name: true, kind: true, credits: true }))
      .max(100),
  })
  .superRefine((input, ctx) => {
    uniqueCodes(input.programs, ctx, "programs");
    uniqueCodes(input.subjects, ctx, "subjects");
    if (input.programs.length + input.subjects.length === 0) {
      ctx.addIssue({ code: "custom", path: ["programs"], message: "Nothing to add" });
    }
  });
export type StructureInput = z.infer<typeof StructureInputSchema>;

export const StructureResultSchema = z.strictObject({
  programs: z.array(ProgramSchema),
  subjects: z.array(SubjectSchema),
});
export type StructureResult = z.infer<typeof StructureResultSchema>;

/** A subject taught to one class group. The server checks that the period belongs to the academic year. */
export const SubjectOfferingSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    /** AcademicCalendar id. */
    academicYearId: IdSchema,
    /** AcademicPeriod id, or null for the whole year. */
    periodId: IdSchema.nullable(),
    classGroupId: IdSchema,
    subjectId: IdSchema,
    staffProfileIds: z.array(IdSchema).max(10),
    weeklyPeriods: z.int().min(0).max(60).nullable(),
    ...timestamps,
  })
  .refine(validTimestampOrder, timestampOrderIssue)
  .refine(
    (offering) => new Set(offering.staffProfileIds).size === offering.staffProfileIds.length,
    {
      message: "staffProfileIds has duplicates",
      path: ["staffProfileIds"],
    },
  );
export type SubjectOffering = z.infer<typeof SubjectOfferingSchema>;

const uniqueIds = (ids: readonly string[]) => new Set(ids).size === ids.length;

const offeringInputFields = {
  periodId: IdSchema.nullable(),
  staffProfileIds: z.array(IdSchema).max(10).refine(uniqueIds, "An ID is used twice"),
  weeklyPeriods: z.int().min(0).max(60).nullable(),
};

/** Changes when a subject is taught, by whom and how often; class and subject stay (NEX-791). */
export const SubjectOfferingUpdateSchema = z.strictObject(offeringInputFields);
export type SubjectOfferingUpdate = z.infer<typeof SubjectOfferingUpdateSchema>;

/** Gives subjects to one class group, all of them or none (NEX-791). */
export const SubjectOfferingsInputSchema = z.strictObject({
  classGroupId: IdSchema,
  offerings: z
    .array(z.strictObject({ subjectId: IdSchema, ...offeringInputFields }))
    .min(1)
    .max(40),
});
export type SubjectOfferingsInput = z.infer<typeof SubjectOfferingsInputSchema>;

export const SubjectOfferingsResultSchema = z.strictObject({
  subjectOfferings: z.array(SubjectOfferingSchema),
});
export type SubjectOfferingsResult = z.infer<typeof SubjectOfferingsResultSchema>;

/** Copies class groups into another academic year, without learners and teachers (NEX-791). */
export const ClassGroupCopyInputSchema = z.strictObject({
  /** The year that gets the copies. */
  academicYearId: IdSchema,
  classGroupIds: z.array(IdSchema).min(1).max(200).refine(uniqueIds, "An ID is used twice"),
  withSubjects: z.boolean(),
});
export type ClassGroupCopyInput = z.infer<typeof ClassGroupCopyInputSchema>;

export const ClassGroupCopyResultSchema = z.strictObject({
  classGroups: z.array(ClassGroupSchema),
  subjectOfferings: z.array(SubjectOfferingSchema),
});
export type ClassGroupCopyResult = z.infer<typeof ClassGroupCopyResultSchema>;

/** A current staff member who can be given a class (NEX-791). */
export const TeacherSchema = z.strictObject({
  staffProfileId: IdSchema,
  name: NameSchema,
  institutionId: IdSchema,
  campusId: IdSchema.nullable(),
});
export type Teacher = z.infer<typeof TeacherSchema>;
