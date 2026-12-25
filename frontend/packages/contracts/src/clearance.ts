import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
export const ClearanceSchema = z
  .strictObject({
    id: IdSchema,
    scanCount: z.int().nonnegative(),
    remaining: z.array(z.string()),
    cleared: z.boolean(),
  })
  .refine((row) => !row.cleared || !row.remaining.length);
export const InspectionSchema = z.strictObject({
  tripId: IdSchema,
  scanCount: z.int().nonnegative(),
  inspectedEmpty: z.literal(true),
  clientId: z.uuid(),
  at: UtcDateTimeSchema,
});
export type InspectionInput = z.infer<typeof InspectionSchema>;
export const ArrivalSchema = z.strictObject({ learnerId: IdSchema });
