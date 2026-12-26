import { it, expect } from "vitest";
import { ConnectorProbeSchema, ConnectorStatusSchema } from "./connector-setup";
it("has no credential input or payment and message retry preview", () => {
  const valid = { minutes: 15, provider: "example" };
  expect(ConnectorProbeSchema.safeParse(valid).success).toBe(true);
  expect(ConnectorProbeSchema.safeParse({ ...valid, password: "no" }).success).toBe(false);
  const status = {
    options: [],
    lastSuccess: null,
    silent: false,
    minutes: null,
    testId: null,
    retry: null,
  };
  expect(ConnectorStatusSchema.safeParse(status).success).toBe(true);
  for (const entity of ["payment", "message"])
    expect(
      ConnectorStatusSchema.safeParse({
        ...status,
        retry: { jobId: "job", fields: ["total"], entity },
      }).success,
    ).toBe(false);
});
