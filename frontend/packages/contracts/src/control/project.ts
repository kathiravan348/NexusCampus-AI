import { z } from "zod";
import { LaunchStepKeySchema } from "../tenancy";
import { IdSchema, IsoDateSchema, UtcDateTimeSchema } from "../common";

export const ProjectKindSchema = z.enum([
  "onboarding",
  "migration",
  "self_hosted_install",
  "training",
]);
export type ProjectKind = z.infer<typeof ProjectKindSchema>;

export const ProjectTaskSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  done: z.boolean(),
  dueDate: IsoDateSchema.nullable(),
});
export type ProjectTask = z.infer<typeof ProjectTaskSchema>;

/** An implementation project for a customer (P15): onboarding plan, data migration, install, training. */
export const ImplementationProjectSchema = z
  .strictObject({
    id: IdSchema,
    accountId: IdSchema,
    kind: ProjectKindSchema,
    status: z.enum(["planned", "in_progress", "live", "on_hold"]),
    leadStaffId: IdSchema,
    goLiveDate: IsoDateSchema.nullable(),
    tasks: z.array(ProjectTaskSchema).min(1),
    /** Plan drafted by AI for a consultant to edit (P15). */
    planAiDrafted: z.boolean(),
    createdAt: UtcDateTimeSchema,
  })
  .refine((p) => p.status !== "live" || (p.goLiveDate !== null && p.tasks.every((t) => t.done)), {
    message: "a live project has a go-live date and every task done",
    path: ["status"],
  });
export type ImplementationProject = z.infer<typeof ImplementationProjectSchema>;

const CountSchema = z.number().int().min(0).max(100_000);
const LAUNCH_STEPS = LaunchStepKeySchema.options;

/** What a customer's server reports about its launch (NEX-817): counts and days only (V-7). */
export const LaunchReportSchema = z
  .strictObject({
    deploymentId: IdSchema,
    accountId: IdSchema,
    tenantId: IdSchema,
    institutions: CountSchema.min(1),
    live: CountSchema,
    steps: z
      .array(
        z
          .strictObject({
            key: LaunchStepKeySchema,
            signed: CountSchema,
            lastSignedOn: IsoDateSchema.nullable(),
          })
          .refine((step) => step.signed > 0 === (step.lastSignedOn !== null), {
            message: "a signed step has a day",
          }),
      )
      .length(4),
    reportedAt: UtcDateTimeSchema,
  })
  .refine((row) => row.steps.every((step, i) => step.key === LAUNCH_STEPS[i]), {
    message: "each step once, in order",
    path: ["steps"],
  })
  .refine(
    (row) => Math.max(row.live, ...row.steps.map((step) => step.signed)) <= row.institutions,
    { message: "a count is higher than the number of institutions", path: ["institutions"] },
  );
export type LaunchReport = z.infer<typeof LaunchReportSchema>;
