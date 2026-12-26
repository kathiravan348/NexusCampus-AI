import { expect, it } from "vitest";
import { GateAttemptSchema, GateReleaseSchema, GatePickupSchema } from "./gate-pickup";
it("separates attempted checks from confirmed collections", () => {
  const base = {
    learnerId: "student",
    day: "2026-12-26",
    deviceId: "desk",
    clientId: crypto.randomUUID(),
  };
  const handover = { ...base, guardianId: "guardian", dismissal: null, identityConfirmed: true };
  expect(GateAttemptSchema.safeParse(handover).success).toBe(false);
  expect(GateReleaseSchema.safeParse(handover).success).toBe(true);
  expect(GateReleaseSchema.safeParse(base).success).toBe(false);
  expect(
    GatePickupSchema.safeParse({
      learnerId: "student",
      name: "Example",
      day: base.day,
      dismissal: null,
      guardians: [],
      collected: false,
      overdue: true,
      missingPass: false,
      missingClass: false,
    }).success,
  ).toBe(false);
});
