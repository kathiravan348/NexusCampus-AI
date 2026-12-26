import { it, expect } from "vitest";
import { DeviceSimulationSchema, DeviceReportSchema } from "./device-adapter";
it("accepts only scenario selection and three counted samples", () => {
  const sample = { adapter: "gate", scenario: "duplicate" };
  expect(DeviceSimulationSchema.safeParse(sample).success).toBe(true);
  expect(DeviceSimulationSchema.safeParse({ ...sample, subjectId: "hidden" }).success).toBe(false);
  const report = { adapter: "gate", duplicates: 1, rejected: 0, accepted: 2 };
  expect(DeviceReportSchema.safeParse(report).success).toBe(true);
  expect(DeviceReportSchema.safeParse({ ...report, accepted: 3 }).success).toBe(false);
});
