import { z } from "zod";
import { IdSchema } from "./common";
export const PickupDeskSchema = z.enum(["family", "school", "bus", "gate"]);
export type PickupDesk = z.infer<typeof PickupDeskSchema>;
export const BusPickupInputSchema = z.strictObject({ tripId: IdSchema, learnerId: IdSchema });
export type BusPickupInput = z.infer<typeof BusPickupInputSchema>;
export const BusPickupSchema = BusPickupInputSchema.extend({
  name: z.string().min(1),
  route: z.string().min(1),
  requested: z.boolean(),
  approved: z.boolean(),
  bus: z.boolean(),
  gate: z.boolean(),
  boarded: z.boolean(),
}).refine((x) => (!x.approved || x.requested) && (!(x.bus || x.gate) || x.approved));
export type BusPickup = z.infer<typeof BusPickupSchema>;
