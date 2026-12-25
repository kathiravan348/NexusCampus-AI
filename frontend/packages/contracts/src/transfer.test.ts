import { it, expect } from "vitest";
import { BusManifestSchema } from "./transfer";
it("rejects a duplicate passenger", () => {
  const rider = { id: "learner", name: "Ali", transferred: false };
  const row = { id: "trip", original: "BUS1", replacement: "BUS2", choices: [], riders: [rider] };
  expect(BusManifestSchema.parse(row)).toEqual(row);
  expect(BusManifestSchema.safeParse({ ...row, riders: [rider, rider] }).success).toBe(false);
});
