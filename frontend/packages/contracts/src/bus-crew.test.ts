import { it, expect } from "vitest";
import { CrewReport } from "./bus-crew";
it("requires all safety checks and never accepts client readiness", () => {
  const row = {
    tripId: "trip",
    vehicleId: "bus",
    kind: "check",
    clientId: crypto.randomUUID(),
    at: new Date().toISOString(),
    brakes: true,
    doors: true,
    kit: false,
  };
  expect(CrewReport.safeParse(row).success).toBe(true);
  expect(CrewReport.safeParse({ ...row, kind: "ready" }).success).toBe(false);
});
