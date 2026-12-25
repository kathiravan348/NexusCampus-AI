import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
export const BusMessageSchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1),
  at: UtcDateTimeSchema,
  event: z.enum(["boarded", "alighted", "arrived"]),
});
export type BusMessage = z.infer<typeof BusMessageSchema>;
