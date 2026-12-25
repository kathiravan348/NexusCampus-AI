import { it, expect } from "vitest";
import { ClearanceSchema, InspectionSchema, ArrivalSchema } from "./clearance";
it("rejects false clearance, unverified inspections and travel details in class", () => {
  expect(
    ClearanceSchema.safeParse({ id: "t", remaining: ["Test"], scanCount: 1, cleared: true })
      .success,
  ).toBe(false);
  expect(
    InspectionSchema.safeParse({
      tripId: "t",
      scanCount: 1,
      inspectedEmpty: false,
      at: new Date().toISOString(),
      clientId: crypto.randomUUID(),
    }).success,
  ).toBe(false);
  expect(ArrivalSchema.safeParse({ learnerId: "a", stop: "b" }).success).toBe(false);
});
