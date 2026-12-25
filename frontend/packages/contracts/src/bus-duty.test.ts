import { expect, it } from "vitest";
import { BusDutyInputSchema, BusRosterSchema } from "./bus-duty";
it("rejects invalid backups and contact fields", () => {
  for (const takerId of [null, "a"])
    expect(BusDutyInputSchema.safeParse({ takerId, backupId: "a" }).success).toBe(false);
  const rider = { learnerId: "l", name: "Test", stopId: "a", stop: "A", marks: [] };
  const trip = {
    id: "t",
    vehicleId: "v",
    stops: ["A"],
    date: "2026-12-25",
    route: "Bus",
    running: true,
    riders: [rider],
  };
  expect(BusRosterSchema.safeParse(trip).success).toBe(true);
  expect(BusRosterSchema.safeParse({ ...trip, riders: [{ ...rider, phone: "123" }] }).success).toBe(
    false,
  );
});
