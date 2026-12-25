import { it, expect } from "vitest";
import { BusMessageSchema } from "./family";
it("keeps routes and rider lists out of family messages", () => {
  const row = { id: "scan", name: "Mai", at: "2026-12-24T07:00:00Z", event: "arrived" };
  expect(BusMessageSchema.parse(row)).toEqual(row);
  expect(BusMessageSchema.safeParse({ ...row, stopId: "a" }).success).toBe(false);
});
