import { z } from "zod";
import { IdSchema, IsoDateSchema, UtcDateTimeSchema } from "./common";
import { AttendanceStatusSchema } from "./attendance";
export const ReaderTrialSchema = z.strictObject({
  linkId: IdSchema,
  name: z.string(),
  day: IsoDateSchema,
  marks: z.array(AttendanceStatusSchema),
  taps: z.array(
    z.strictObject({
      direction: z.enum(["in", "out"]),
      scannedAt: UtcDateTimeSchema,
      receivedAt: UtcDateTimeSchema,
    }),
  ),
  finding: z.enum(["unmarked", "missed", "mismatch", "agree"]),
  repeated: z.boolean(),
});
