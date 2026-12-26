import { z } from "zod";
import { AttentionCodeSchema, AttentionEntrySchema } from "./attention";
import { IdSchema, UtcDateTimeSchema } from "./common";
import { HomeFigureSchema } from "./figures";

/** One child of a guardian, or the learner's own entry (NEX-857): counts and sums, no name and no reason. */
export const ChildHomeSchema = z
  .strictObject({
    learnerId: IdSchema,
    waiting: z.array(AttentionEntrySchema).max(8),
    checked: z.array(AttentionCodeSchema).max(8),
    figures: z.array(HomeFigureSchema).max(8),
  })
  .refine((child) => child.waiting.every((entry) => child.checked.includes(entry.code)), {
    message: "an entry must be among the checked kinds",
    path: ["waiting"],
  });
export type ChildHome = z.infer<typeof ChildHomeSchema>;

export const ChildrenHomeSchema = z.strictObject({
  /** Empty for staff and leaders. */
  children: z.array(ChildHomeSchema).max(10),
  generatedAt: UtcDateTimeSchema,
});
export type ChildrenHome = z.infer<typeof ChildrenHomeSchema>;
