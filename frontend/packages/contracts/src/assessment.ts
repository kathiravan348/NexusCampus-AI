import { z } from "zod";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";

const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };
const validTimestampOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  Date.parse(updatedAt) >= Date.parse(createdAt);
const timestampOrderIssue = {
  message: "updatedAt is before createdAt",
  path: ["updatedAt"],
};

const PercentSchema = z.number().min(0).max(100);
const RubricCodeSchema = z.string().trim().min(1).max(20);

export const GradeBandSchema = z
  .strictObject({
    code: z.string().trim().min(1).max(8),
    label: z.string().trim().min(1).max(40),
    minPercent: PercentSchema,
    maxPercent: PercentSchema,
    gradePoint: z.number().min(0).max(10).multipleOf(0.1).nullable(),
  })
  .refine((band) => band.minPercent <= band.maxPercent, {
    message: "maxPercent is below minPercent",
    path: ["maxPercent"],
  });
export type GradeBand = z.infer<typeof GradeBandSchema>;

export const GradingSchemeKindSchema = z.enum([
  "percent",
  "letter",
  "gpa",
  "descriptor",
  "competency",
]);
export type GradingSchemeKind = z.infer<typeof GradingSchemeKindSchema>;

function bandsCover({ bands }: { bands: readonly GradeBand[] }): boolean {
  const ordered = [...bands].sort(
    (a, b) => a.minPercent - b.minPercent || a.maxPercent - b.maxPercent,
  );
  return (
    ordered[ordered.length - 1]?.maxPercent === 100 &&
    ordered.every((band, index) => band.minPercent === (ordered[index - 1]?.maxPercent ?? 0))
  );
}
const bandsIssue = {
  message: "Grade bands must cover 0 to 100 without gaps or overlaps",
  path: ["bands"],
};

/** Bands include their minimum and exclude their maximum, except the final band includes 100. */
export const GradingSchemeSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    name: NameSchema,
    kind: GradingSchemeKindSchema,
    bands: z.array(GradeBandSchema).min(1).max(20),
    ...timestamps,
  })
  .refine(bandsCover, bandsIssue)
  .refine(validTimestampOrder, timestampOrderIssue);
export type GradingScheme = z.infer<typeof GradingSchemeSchema>;

export const AssessmentKindSchema = z.enum([
  "test",
  "assignment",
  "project",
  "practical",
  "oral",
  "observation",
]);
export type AssessmentKind = z.infer<typeof AssessmentKindSchema>;

export const AssessmentStatusSchema = z.enum([
  "draft",
  "open",
  "marking",
  "moderated",
  "published",
]);
export type AssessmentStatus = z.infer<typeof AssessmentStatusSchema>;

export const AssessmentSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    subjectOfferingId: IdSchema,
    name: NameSchema,
    kind: AssessmentKindSchema,
    maxMarks: z.number().min(1).max(1000).multipleOf(0.5),
    weightPercent: PercentSchema,
    rubricId: IdSchema.nullable(),
    dueOn: IsoDateSchema.nullable(),
    status: AssessmentStatusSchema,
    ...timestamps,
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type Assessment = z.infer<typeof AssessmentSchema>;

const RubricLevelSchema = z.strictObject({
  score: z.int().min(0).max(10),
  descriptor: z.string().trim().min(1).max(200),
});

const RubricCriterionSchema = z.strictObject({
  code: RubricCodeSchema,
  label: NameSchema,
  levels: z.array(RubricLevelSchema).min(2).max(6),
});

export const RubricSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  name: NameSchema,
  criteria: z.array(RubricCriterionSchema).min(1).max(20),
});
export type Rubric = z.infer<typeof RubricSchema>;

const markEntryFields = {
  /** The server checks this against the assessment's maximum. */
  marks: z.number().min(0).multipleOf(0.5).nullable(),
  absent: z.boolean(),
  rubricScores: z.record(RubricCodeSchema, z.int()).nullable(),
  /** Personal data (V-7). */
  remark: z.string().max(500).nullable(),
};

function validAbsentMarks(entry: { absent: boolean; marks: number | null }) {
  return !entry.absent || entry.marks === null;
}

const absentMarksIssue = {
  message: "marks must be null for an absent learner",
  path: ["marks"],
};

export const MarkEntryInputSchema = z
  .strictObject(markEntryFields)
  .refine(validAbsentMarks, absentMarksIssue);
export type MarkEntryInput = z.infer<typeof MarkEntryInputSchema>;

export const MarkEntrySchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    assessmentId: IdSchema,
    learnerId: IdSchema,
    ...markEntryFields,
    enteredByStaffProfileId: IdSchema,
    enteredAt: UtcDateTimeSchema,
    /** Device that recorded the mark offline (L2). */
    deviceId: IdSchema.nullable(),
  })
  .refine(validAbsentMarks, absentMarksIssue);
export type MarkEntry = z.infer<typeof MarkEntrySchema>;

/* Gradebook setup (NEX-810). */

export const GradingSchemeInputSchema = z
  .strictObject({
    institutionId: IdSchema,
    name: NameSchema,
    kind: GradingSchemeKindSchema,
    bands: z.array(GradeBandSchema).min(1).max(20),
  })
  .refine(bandsCover, bandsIssue)
  .superRefine(({ bands }, ctx) => {
    const codes = bands.map((band) => band.code.toLowerCase());
    codes.forEach((code, index) => {
      if (codes.indexOf(code) < index) {
        ctx.addIssue({
          code: "custom",
          message: "Grade codes must differ",
          path: ["bands", index, "code"],
        });
      }
    });
  });
export type GradingSchemeInput = z.infer<typeof GradingSchemeInputSchema>;

const WeightSchema = PercentSchema.refine(
  (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6,
  { message: "Use at most two decimals" },
);

/** A new assessment is a draft; its subject stays. */
export const AssessmentInputSchema = z.strictObject({
  subjectOfferingId: IdSchema,
  name: NameSchema,
  kind: AssessmentKindSchema,
  maxMarks: z.number().min(1).max(1000).multipleOf(0.5),
  weightPercent: WeightSchema,
  rubricId: IdSchema.nullable(),
  dueOn: IsoDateSchema.nullable(),
});
export type AssessmentInput = z.infer<typeof AssessmentInputSchema>;

export const AssessmentStatusInputSchema = z.strictObject({ status: AssessmentStatusSchema });

const weightsShape = {
  /** Grades appear only with a scheme. */
  gradingSchemeId: IdSchema.nullable(),
  weights: z
    .array(z.strictObject({ assessmentId: IdSchema, weightPercent: WeightSchema }))
    .min(1)
    .max(100)
    .refine((rows) => new Set(rows.map((row) => row.assessmentId)).size === rows.length, {
      message: "Give each assessment once",
    }),
};
/** Every assessment of the subject, drafts included. */
export const WeightsInputSchema = z.strictObject(weightsShape);
export type WeightsInput = z.infer<typeof WeightsInputSchema>;
export const WeightsSaveInputSchema = z.strictObject({
  ...weightsShape,
  /** How many learners the preview showed as changed. */
  changed: z.int().nonnegative(),
});
export type WeightsSaveInput = z.infer<typeof WeightsSaveInputSchema>;

/** `percent` is null when nothing counts yet; `incomplete` when a paper has neither a mark nor an absence (D238). */
export const SubjectResultSchema = z.strictObject({
  percent: PercentSchema.nullable(),
  grade: z.string().nullable(),
  incomplete: z.boolean(),
});
export type SubjectResult = z.infer<typeof SubjectResultSchema>;

export const WeightsPreviewSchema = z.strictObject({
  rows: z.array(
    z.strictObject({
      learnerId: IdSchema,
      rollNumber: z.string().nullable(),
      before: SubjectResultSchema,
      after: SubjectResultSchema,
    }),
  ),
  changed: z.int().nonnegative(),
});
export type WeightsPreview = z.infer<typeof WeightsPreviewSchema>;

/** Blank mark sheet, marksheet of a subject or results of a class (NEX-811). */
export const GradebookPaperInputSchema = z
  .strictObject({
    kind: z.enum(["blank", "marks", "result"]),
    output: z.enum(["print", "xlsx"]),
    classGroupId: IdSchema,
    /** Set iff `kind` is `blank`. */
    assessmentId: IdSchema.nullable(),
    /** Set iff `kind` is `marks`. */
    subjectOfferingId: IdSchema.nullable(),
    gradingSchemeId: IdSchema.nullable(),
  })
  .refine((input) => (input.assessmentId !== null) === (input.kind === "blank"), {
    message: "assessmentId belongs to a blank sheet",
    path: ["assessmentId"],
  })
  .refine((input) => (input.subjectOfferingId !== null) === (input.kind === "marks"), {
    message: "subjectOfferingId belongs to a marksheet",
    path: ["subjectOfferingId"],
  })
  .refine((input) => input.kind !== "blank" || input.gradingSchemeId === null, {
    message: "a blank sheet has no grades",
    path: ["gradingSchemeId"],
  });
export type GradebookPaperInput = z.infer<typeof GradebookPaperInputSchema>;

/** Names and marks, never remarks (G-6). Not kept on the device. */
export const GradebookPaperSchema = z
  .strictObject({
    className: z.string(),
    /** Assessments on the paper whose marks can still change. */
    openAssessments: z.int().nonnegative(),
    assessments: z.array(
      z.strictObject({
        id: IdSchema,
        name: z.string(),
        maxMarks: z.number(),
        weightPercent: PercentSchema,
        dueOn: IsoDateSchema.nullable(),
      }),
    ),
    subjects: z.array(z.strictObject({ subjectOfferingId: IdSchema, name: z.string() })),
    rows: z.array(
      z.strictObject({
        learnerId: IdSchema,
        name: z.string(),
        learnerNumber: z.string(),
        rollNumber: z.string().nullable(),
        /** One per assessment on a marksheet, else empty. */
        cells: z.array(
          z.strictObject({
            /** `not_enrolled`: due before the learner joined the class. */
            state: z.enum(["marked", "absent", "unmarked", "not_enrolled"]),
            marks: z.number().nullable(),
          }),
        ),
        /** One per subject, empty on a blank sheet. */
        results: z.array(SubjectResultSchema),
      }),
    ),
  })
  .refine(
    ({ assessments, subjects, rows }) =>
      rows.every(
        ({ cells, results }) =>
          [0, assessments.length].includes(cells.length) &&
          [0, subjects.length].includes(results.length),
      ),
    { message: "cells match the assessments and results the subjects", path: ["rows"] },
  );
export type GradebookPaper = z.infer<typeof GradebookPaperSchema>;
