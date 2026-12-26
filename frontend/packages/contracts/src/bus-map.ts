import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
import { LatitudeSchema, LongitudeSchema } from "./transport";

/** A stop with a place, and when the bus should be there. Families get only their own child's stop (NEX-847). */
export const LiveStopSchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1),
  latitude: LatitudeSchema,
  longitude: LongitudeSchema,
  scheduled: UtcDateTimeSchema,
  /** Null when the stop is passed or the bus sends no position. */
  arrival: UtcDateTimeSchema.nullable(),
  passed: z.boolean(),
});
export type LiveStop = z.infer<typeof LiveStopSchema>;

/** A bus on a running trip today. */
export const LiveBusSchema = z.strictObject({
  tripId: IdSchema,
  route: z.string().min(1),
  plate: z.string().min(1),
  /** The last position; null before the first one. */
  at: UtcDateTimeSchema.nullable(),
  latitude: LatitudeSchema.nullable(),
  longitude: LongitudeSchema.nullable(),
  /** No position for longer than the bus allows. */
  silent: z.boolean(),
  delayMinutes: z.int().min(0).nullable(),
  late: z.boolean(),
  stops: z.array(LiveStopSchema),
});
export type LiveBus = z.infer<typeof LiveBusSchema>;
