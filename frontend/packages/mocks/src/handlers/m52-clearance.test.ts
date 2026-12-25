import { afterEach, it, expect } from "vitest";
import { mockDb, resetMockDb } from "../db";
import { snapshot } from "./m52-clearance";
afterEach(() => resetMockDb());
it("uses event time, not sync order, and never auto-clears", () => {
  const scan = mockDb.boardingScans[0]!;
  const trip = mockDb.transportTrips.find((x) => x.id === scan.tripId)!;
  mockDb.boardingScans.splice(
    0,
    mockDb.boardingScans.length,
    { ...scan, event: "alighted", at: "2026-12-25T10:00:00Z" },
    { ...scan, event: "boarded", at: "2026-12-25T09:00:00Z" },
  );
  const data = snapshot(trip);
  expect(data.cleared).toBe(false);
  expect(data.arrived.has(scan.learnerId)).toBe(true);
  expect(data.onboard.size).toBe(0);
});
