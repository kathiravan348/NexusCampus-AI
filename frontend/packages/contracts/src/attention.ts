import { z } from "zod";
import { IsoDateSchema, ModuleIdSchema, UtcDateTimeSchema } from "./common";
import { HomeCardSchema, HomeCardSeveritySchema } from "./homes";

/** Kinds of work the needs-attention list knows (NEX-852, D341). */
export const AttentionCodeSchema = z.enum([
  "boardersLate",
  "dataRequests",
  "registers",
  "learnerLeave",
  "marks",
  "reportCards",
  "lessonPlans",
  "applications",
  "overdueFees",
  "refunds",
  "staffLeave",
  "outPasses",
  "purchases",
  "repairs",
  "serviceRequests",
  "tripsNoTaker",
  "visitorsLate",
  "feesDue",
  "tripConsents",
  "assignmentsDue",
  "leaveWaiting",
]);
export type AttentionCode = z.infer<typeof AttentionCodeSchema>;

/** One kind of work that waits for the viewer: counts only, never a name or a record id (G-6). */
export const AttentionEntrySchema = z
  .strictObject({
    code: AttentionCodeSchema,
    moduleId: ModuleIdSchema,
    count: z.int().min(1),
    /** How many of them passed their own date in the module. */
    late: z.int().min(0),
    oldestOn: IsoDateSchema.nullable(),
    urgency: HomeCardSeveritySchema,
    href: HomeCardSchema.shape.href,
  })
  .refine((entry) => entry.late <= entry.count, {
    message: "late cannot exceed count",
    path: ["late"],
  });
export type AttentionEntry = z.infer<typeof AttentionEntrySchema>;

/** `checked` lists every kind the viewer's rights cover, also those with nothing waiting. */
export const AttentionSchema = z
  .strictObject({
    entries: z.array(AttentionEntrySchema).max(40),
    checked: z.array(AttentionCodeSchema).max(40),
    generatedAt: UtcDateTimeSchema,
  })
  .refine((list) => list.entries.every((entry) => list.checked.includes(entry.code)), {
    message: "an entry must be among the checked kinds",
    path: ["entries"],
  });
export type Attention = z.infer<typeof AttentionSchema>;
