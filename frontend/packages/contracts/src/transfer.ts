import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
export const BusManifestSchema = z
  .strictObject({
    id: IdSchema,
    original: z.string(),
    replacement: z.string().nullable(),
    choices: z.array(z.strictObject({ id: IdSchema, plate: z.string(), driver: z.string() })),
    riders: z.array(z.strictObject({ id: IdSchema, name: z.string(), transferred: z.boolean() })),
  })
  .refine((x) => new Set(x.riders.map((r) => r.id)).size === x.riders.length);
export const ReplacementSchema = z.strictObject({ assignmentId: IdSchema });
export const BusTransferSchema = z.strictObject({
  tripId: IdSchema,
  learnerId: IdSchema,
  clientId: z.uuid(),
  at: UtcDateTimeSchema,
});
export type BusTransferInput = z.infer<typeof BusTransferSchema>;
export type BusManifest = z.infer<typeof BusManifestSchema>;
