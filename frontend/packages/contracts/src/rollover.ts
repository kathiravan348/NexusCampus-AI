import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
import { MessageKeySchema } from "./studio";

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

export const RolloverRunStatusSchema = z.enum([
  "draft",
  "dry_run_ready",
  "running",
  "completed",
  "rolled_back",
  "failed",
  "discarded",
]);
export type RolloverRunStatus = z.infer<typeof RolloverRunStatusSchema>;

export const RolloverCountsSchema = z.strictObject({
  promote: z.int().min(0),
  detain: z.int().min(0),
  graduate: z.int().min(0),
  transfer: z.int().min(0),
  skip: z.int().min(0),
});
export type RolloverCounts = z.infer<typeof RolloverCountsSchema>;

/** Year-end academic rollover run (M86) moving learners from one academic year to the next. */
export const RolloverRunSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    fromAcademicYearId: IdSchema,
    toAcademicYearId: IdSchema,
    status: RolloverRunStatusSchema,
    counts: RolloverCountsSchema,
    carryForwardFees: z.boolean(),
    rollbackUntil: UtcDateTimeSchema.nullable(),
    createdByStaffProfileId: IdSchema,
    ...timestamps,
  })
  .refine((run) => run.toAcademicYearId !== run.fromAcademicYearId, {
    message: "toAcademicYearId must differ from fromAcademicYearId",
    path: ["toAcademicYearId"],
  })
  .refine((run) => (run.rollbackUntil !== null) === (run.status === "completed"), {
    message: "rollbackUntil must be set iff status is completed",
    path: ["rollbackUntil"],
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type RolloverRun = z.infer<typeof RolloverRunSchema>;

export const PromotionActionSchema = z.enum(["promote", "detain", "graduate", "transfer", "skip"]);
export type PromotionAction = z.infer<typeof PromotionActionSchema>;

const needsTargetClassGroup = (action: PromotionAction) =>
  action === "promote" || action === "detain";

const decisionFields = {
  id: IdSchema,
  tenantId: IdSchema,
  runId: IdSchema,
  learnerId: IdSchema,
  action: PromotionActionSchema,
  toClassGroupId: IdSchema.nullable(),
  reasonKey: MessageKeySchema.nullable(),
  overriddenByStaffProfileId: IdSchema.nullable(),
};
const targetMatchesAction = (d: { action: PromotionAction; toClassGroupId: string | null }) =>
  (d.toClassGroupId !== null) === needsTargetClassGroup(d.action);
const targetIssue = {
  message: "toClassGroupId must be set iff action is promote or detain",
  path: ["toClassGroupId"],
};
/** Per-learner promotion decision inside a rollover run (M86). */
export const PromotionDecisionSchema = z
  .strictObject(decisionFields)
  .refine(targetMatchesAction, targetIssue);
export type PromotionDecision = z.infer<typeof PromotionDecisionSchema>;
/** On lists: with the learner's name, for viewers who may read learners at the institution (NEX-816). */
export const PromotionDecisionReadSchema = z
  .strictObject({ ...decisionFields, learnerName: z.string().nullable() })
  .refine(targetMatchesAction, targetIssue);
export type PromotionDecisionRead = z.infer<typeof PromotionDecisionReadSchema>;

/**
 * Starts a rollover run with its dry run (M86, D84): one decision per learner with an active enrolment in a class
 * group of the institution in the from-year. `carryForwardFees` is stored only; fee carry-forward is later work.
 */
export const RolloverRunInputSchema = z
  .strictObject({
    institutionId: IdSchema,
    fromAcademicYearId: IdSchema,
    toAcademicYearId: IdSchema,
    carryForwardFees: z.boolean(),
  })
  .refine((run) => run.toAcademicYearId !== run.fromAcademicYearId, {
    message: "toAcademicYearId must differ from fromAcademicYearId",
    path: ["toAcademicYearId"],
  });
export type RolloverRunInput = z.infer<typeof RolloverRunInputSchema>;

/** Overrides one promotion decision while the run's dry run is ready (M86, D84). */
export const PromotionDecisionInputSchema = z
  .strictObject({
    action: PromotionActionSchema,
    toClassGroupId: IdSchema.nullable(),
    reasonKey: MessageKeySchema.nullable(),
  })
  .refine((d) => (d.toClassGroupId !== null) === needsTargetClassGroup(d.action), {
    message: "toClassGroupId must be set iff action is promote or detain",
    path: ["toClassGroupId"],
  });
export type PromotionDecisionInput = z.infer<typeof PromotionDecisionInputSchema>;

/** Changes many decisions of a dry run together: all or none (NEX-815). */
export const DecisionsChangeInputSchema = z
  .strictObject({
    decisionIds: z.array(IdSchema).min(1).max(200),
    action: PromotionActionSchema,
    toClassGroupId: IdSchema.nullable(),
    reasonKey: MessageKeySchema.nullable(),
  })
  .refine((d) => (d.toClassGroupId !== null) === needsTargetClassGroup(d.action), {
    message: "toClassGroupId must be set iff action is promote or detain",
    path: ["toClassGroupId"],
  });
export type DecisionsChangeInput = z.infer<typeof DecisionsChangeInputSchema>;
export const DecisionsChangedSchema = z.strictObject({ changed: z.int().min(0) });

/** A run by class: what happens to each class, and how full the classes of the next year get. */
export const RolloverClassesSchema = z.strictObject({
  classes: z.array(
    z.strictObject({ classGroupId: IdSchema, name: z.string(), counts: RolloverCountsSchema }),
  ),
  targets: z.array(
    z.strictObject({
      classGroupId: IdSchema,
      name: z.string(),
      incoming: z.int().min(0),
      /** Learners who are there without this run. */
      enrolled: z.int().min(0),
      capacity: z.int().nullable(),
    }),
  ),
  /** Learners who changed since the dry run; the run is confirmed only at zero (D324). */
  changedSince: z.int().min(0),
});
export type RolloverClasses = z.infer<typeof RolloverClassesSchema>;

export const RehearsalKeySchema = z.enum([
  "placement",
  "capacity",
  "class_teacher",
  "subjects",
  "teachers",
  "timetable",
  "fee_plans",
  "arrears",
  "refunds",
  "exams",
  "report_cards",
  "transport",
  "hostel",
  "courses",
]);
export type RehearsalKey = z.infer<typeof RehearsalKeySchema>;

/** What is not ready for the next year, module by module, before a dry run is confirmed (NEX-816). */
export const RehearsalSchema = z.strictObject({
  checks: z.array(
    z.strictObject({
      key: RehearsalKeySchema,
      /** `module_off` and `no_access` say that nothing was read. */
      state: z.enum(["ok", "attention", "module_off", "no_access"]),
      count: z.int().min(0),
      classGroupIds: z.array(IdSchema),
      amounts: z.array(z.strictObject({ currency: z.string(), amount: z.int().min(0) })),
    }),
  ),
});
export type Rehearsal = z.infer<typeof RehearsalSchema>;
export type RehearsalCheck = Rehearsal["checks"][number];

/** The promotion or the detention list of a run, of one class or all of them. */
export const RunListInputSchema = z.strictObject({
  kind: z.enum(["promotion", "detention"]),
  classGroupId: IdSchema.nullable(),
});
export type RunListInput = z.infer<typeof RunListInputSchema>;
export const RunListSchema = z.strictObject({
  rows: z.array(
    z.strictObject({
      name: z.string(),
      learnerNumber: z.string(),
      fromClass: z.string(),
      toClass: z.string().nullable(),
      action: z.enum(["promote", "graduate", "detain"]),
    }),
  ),
});
export type RunList = z.infer<typeof RunListSchema>;
