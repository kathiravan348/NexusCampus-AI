import { it, expect } from "vitest";
import { BusPickupSchema, BusPickupInputSchema } from "./pickup";
it("keeps pickup authority server-side", () => {
  const row = {
    tripId: "trip",
    learnerId: "child",
    name: "Adi",
    route: "Green",
    requested: true,
    approved: false,
    gate: false,
    bus: false,
    boarded: false,
  };
  expect(BusPickupSchema.parse(row)).toEqual(row);
  expect(BusPickupSchema.safeParse({ ...row, bus: true }).success).toBe(false);
  expect(BusPickupInputSchema.safeParse(row).success).toBe(false);
});
