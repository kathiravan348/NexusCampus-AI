import { ReaderScanSchema } from "./reader-results";
import { z } from "zod";
import { IdSchema, IsoDateSchema, UtcDateTimeSchema } from "./common";
const action = z.enum(["assign", "handover", "takeover", "missed", "wrong"]);
const choice = z.strictObject({ id: IdSchema, name: z.string().min(1) });
export const DutyChangeSchema = z
  .strictObject({
    deviceId: IdSchema,
    version: z.int().nonnegative(),
    action,
    targetId: IdSchema.optional(),
    backups: z.array(IdSchema).max(50).optional(),
    linkId: IdSchema.optional(),
    day: IsoDateSchema.optional(),
  })
  .refine((v) => {
    if (v.action === "assign")
      return (
        !!v.targetId &&
        !v.day &&
        !v.linkId &&
        new Set([v.targetId, ...(v.backups ?? [])]).size === (v.backups?.length ?? 0) + 1
      );
    if (v.backups) return false;
    if (v.action === "handover") return !!v.targetId && !v.day && !v.linkId;
    if (v.action === "takeover") return !v.targetId && !v.day && !v.linkId;
    return !v.targetId && !!v.day && !!v.linkId;
  });
export const DutySummarySchema = z.strictObject({
  id: IdSchema,
  version: z.int().positive(),
  action,
  changedAt: UtcDateTimeSchema,
  day: IsoDateSchema.nullable(),
  subject: z.string().nullable(),
});
export const ReaderDutySchema = z.strictObject({
  deviceId: IdSchema,
  name: z.string(),
  version: z.int().nonnegative(),
  holder: choice.nullable(),
  backups: z.array(choice),
  candidates: z.array(choice),
  mine: z.boolean(),
  canTake: z.boolean(),
  manage: z.boolean(),
  people: z.array(choice),
  scans: z.array(ReaderScanSchema),
  recent: z.array(DutySummarySchema),
});
export type DutyChange = z.infer<typeof DutyChangeSchema>;
export type ReaderDuty = z.infer<typeof ReaderDutySchema>;
