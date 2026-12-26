import { z } from "zod";
import { IdSchema, IsoDateSchema, UtcDateTimeSchema } from "./common";
export const ReaderCandidateSchema = z.strictObject({
  profileId: IdSchema,
  name: z.string().min(1),
  kind: z.enum(["staff", "learner"]),
});
const dates = { startsOn: IsoDateSchema, endsOn: IsoDateSchema };
export const ReaderLinkInputSchema = z
  .strictObject({
    ...dates,
    profileId: IdSchema,
    deviceId: IdSchema,
    machineCode: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  })
  .refine((v) => v.startsOn <= v.endsOn);
export const ReaderLinkSchema = z.strictObject({
  ...dates,
  id: IdSchema,
  deviceId: IdSchema,
  name: z.string().min(1),
});
export const ReaderScanSchema = z.strictObject({
  id: IdSchema,
  deviceId: IdSchema,
  name: z.string().min(1),
  direction: z.enum(["in", "out"]),
  scannedAt: UtcDateTimeSchema,
  receivedAt: UtcDateTimeSchema,
});
export type ReaderLinkInput = z.infer<typeof ReaderLinkInputSchema>;

const days = z.int().min(1).max(36500);
export const DoorRetentionSchema = z.strictObject({ days: days.nullable() });
export const DoorRetentionInputSchema = z.strictObject({ eventId: IdSchema.nullable(), days });
export type DoorRetentionInput = z.infer<typeof DoorRetentionInputSchema>;
