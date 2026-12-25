import { z } from "zod";
import { PhoneE164Schema, IdSchema, IsoDateSchema } from "./common";
import { BoardingEventSchema } from "./transport";

const duty = z.strictObject({
  dispatchPhone: PhoneE164Schema.nullable().optional(),
  takerId: IdSchema.nullable(),
  backupId: IdSchema.nullable(),
});
export const BusDutyInputSchema = duty.refine(
  (x) => !x.backupId || (x.takerId !== null && x.takerId !== x.backupId),
);
export type BusDutyInput = z.infer<typeof BusDutyInputSchema>;
export const BusDutySchema = duty.extend({
  id: IdSchema,
  candidates: z.array(z.strictObject({ id: IdSchema, name: z.string() })),
});
export const BusRosterSchema = z.strictObject({
  id: IdSchema,
  date: IsoDateSchema,
  route: z.string(),
  running: z.boolean(),
  completed: z.boolean().optional(),
  dispatchPhone: PhoneE164Schema.nullable().optional(),
  vehicleId: IdSchema,
  stops: z.array(z.string()),
  riders: z.array(
    z.strictObject({
      learnerId: IdSchema,
      name: z.string(),
      stopId: IdSchema,
      stop: z.string(),
      marks: z.array(z.strictObject({ event: BoardingEventSchema, staffName: z.string() })),
    }),
  ),
});
export type BusRosterData = z.infer<typeof BusRosterSchema>;
