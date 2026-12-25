import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
export const CrewReport = z.strictObject({
  tripId: IdSchema,
  vehicleId: IdSchema,
  at: UtcDateTimeSchema,
  clientId: z.uuid(),
  kind: z.enum(["check", "sos"]),
  brakes: z.boolean(),
  doors: z.boolean(),
  kit: z.boolean(),
});
export type CrewInput = z.infer<typeof CrewReport>;
export const CrewReceipt = z.strictObject({
  id: IdSchema,
  kind: z.enum(["ready", "defect", "sos"]),
  acknowledged: z.boolean(),
});
export const CrewAlert = CrewReceipt.extend({
  route: z.string(),
  plate: z.string(),
  checks: z.int().min(0).max(7),
  at: UtcDateTimeSchema,
});
