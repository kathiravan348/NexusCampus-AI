import { expect, it } from "vitest";
import { ArrivalCheckSchema } from "./arrival-check";
it("allows only an enrolment reference and a reason", () => {
  const row = { learnerId: "learner", reason: "pending" };
  expect(ArrivalCheckSchema.parse(row)).toEqual(row);
  expect(ArrivalCheckSchema.safeParse({ ...row, location: "hidden" }).success).toBe(false);
});
