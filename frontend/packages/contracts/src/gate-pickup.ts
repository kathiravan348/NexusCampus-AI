import { z } from "zod";
import { IdSchema, IsoDateSchema } from "./common";
const dismissal = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
  .nullable();
export const GateAttemptSchema = z.strictObject({
  learnerId: IdSchema,
  day: IsoDateSchema,
  clientId: z.uuid(),
  deviceId: IdSchema,
});
export const GateReleaseSchema = GateAttemptSchema.extend({
  guardianId: IdSchema,
  dismissal,
  identityConfirmed: z.literal(true),
});
export const GateReceiptSchema = z.strictObject({ released: z.boolean(), collected: z.boolean() });
export const GatePickupSchema = z
  .strictObject({
    learnerId: IdSchema,
    name: z.string().min(1),
    day: IsoDateSchema,
    dismissal,
    guardians: z.array(z.strictObject({ id: IdSchema, name: z.string().min(1) })),
    collected: z.boolean(),
    overdue: z.boolean(),
    missingClass: z.boolean(),
    missingPass: z.boolean(),
  })
  .refine(
    (r) =>
      (!r.collected || (!r.guardians.length && !r.overdue)) && (!r.overdue || r.dismissal !== null),
  );
export type GateAttempt = z.infer<typeof GateAttemptSchema>;
export type GateRelease = z.infer<typeof GateReleaseSchema>;
export type GateReceipt = z.infer<typeof GateReceiptSchema>;
export type GatePickupRow = z.infer<typeof GatePickupSchema>;
