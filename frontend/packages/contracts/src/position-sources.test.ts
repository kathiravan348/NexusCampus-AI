import { expect, it } from "vitest";
import {
  SourceSettingsSchema,
  PhoneSampleSchema,
  PositionExpirySchema,
  TrackerRegistrationSchema,
} from "./position-sources";
it("separates sources and prevents a learner or key in a phone request", () => {
  const settings = { vehicleId: "bus", main: "gps", backup: "staff", days: null, silence: 60 };
  expect(SourceSettingsSchema.parse(settings)).toEqual(settings);
  expect(SourceSettingsSchema.safeParse({ ...settings, backup: "gps" }).success).toBe(false);
  const data = { vehicleId: "bus", tripId: "trip", at: "2026-12-26T10:00:00Z" };
  expect(PositionExpirySchema.safeParse({ ...data, days: 0 }).success).toBe(false);
  const sample = { ...data, latitude: 1, longitude: 2, speedKph: null, source: "staff" };
  expect(PhoneSampleSchema.safeParse(sample).success).toBe(true);
  expect(PhoneSampleSchema.safeParse({ ...sample, learnerId: "name" }).success).toBe(false);
  expect(
    TrackerRegistrationSchema.safeParse({ vehicleId: "bus", source: "gps", certificate: "invalid" })
      .success,
  ).toBe(false);
});
