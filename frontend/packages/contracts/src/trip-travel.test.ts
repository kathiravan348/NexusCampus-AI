import { describe, expect, it } from "vitest";
import {
  DrivingRuleInputSchema,
  HiredBusInputSchema,
  TripBusTravelPlanInputSchema,
  TripDriverSheetSchema,
  TripTravelViewSchema,
} from "./trip-travel";

describe("trip-travel contracts", () => {
  it("validates driving rules, bus travel plan, hired bus and driver sheet", () => {
    expect(
      DrivingRuleInputSchema.safeParse({
        maxDriveMinutes: 240,
        minBreakMinutes: 45,
        maxDailyDriveMinutes: 540,
        source: "Transport Act s.14",
      }).success,
    ).toBe(true);
    expect(
      DrivingRuleInputSchema.safeParse({
        maxDriveMinutes: 300,
        minBreakMinutes: 45,
        maxDailyDriveMinutes: 240,
        source: "Invalid",
      }).success,
    ).toBe(false);

    expect(
      TripBusTravelPlanInputSchema.safeParse({
        tripVersion: 1,
        schoolPhone: "+442079460000",
        stops: [
          {
            kind: "rest",
            place: "Highway Plaza",
            plannedAt: "2026-12-20T09:00:00Z",
            minutes: 30,
            createCheckpoint: true,
          },
        ],
        drivers: [
          {
            role: "primary",
            staffProfileId: "rp-1",
            startsAt: "2026-12-20T06:00:00Z",
            endsAt: "2026-12-20T10:00:00Z",
          },
        ],
      }).success,
    ).toBe(true);

    expect(
      HiredBusInputSchema.safeParse({
        tripVersion: 1,
        company: "Premier Coaches",
        plate: "KA01AB1234",
        seats: 40,
        driverName: "Ramesh",
        driverPhone: "+919876543210",
        papers: [{ kind: "registration", last4: "AB12", validUntil: "2026-12-31" }],
      }).success,
    ).toBe(true);

    // Driver sheet forbids learner/staff fields via strictObject.
    expect(
      TripDriverSheetSchema.safeParse({
        tripTitle: "Science camp",
        busLabel: "Coach 1",
        destination: "Hill Station",
        departsAt: "2026-12-20T06:00:00Z",
        returnsAt: "2026-12-22T18:00:00Z",
        timeZone: "UTC",
        schoolName: "Riverside School",
        schoolPhone: "+442079460000",
        stops: [],
        learners: ["Oliver"],
      }).success,
    ).toBe(false);

    expect(
      TripTravelViewSchema.safeParse({
        tripId: "trip-1",
        tripVersion: 1,
        returnDate: "2026-12-22",
        timeZone: "UTC",
        canManage: true,
        canEditRule: true,
        drivingRule: null,
        ruleStatus: "unconfigured",
        breaches: [],
        buses: [],
        allBusesReady: true,
      }).success,
    ).toBe(true);
  });
});
