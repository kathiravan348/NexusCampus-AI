import { z } from "zod";
import { IdSchema } from "./common";
export const ArrivalCheckSchema = z.strictObject({
  learnerId: IdSchema,
  reason: z.enum(["arrival", "pending", "missing", "absent"]),
});
