import { describe, expect, it } from "vitest";
import {
  TripRoomPlacementInputSchema,
  TripStaysPlanInputSchema,
  TripStaysViewSchema,
} from "./trip-stays";

describe("M66 overnight stays contracts", () => {
  it("validates stays plan, room placement fixed reasons and stays view", () => {
    expect(
      TripStaysPlanInputSchema.parse({
        tripVersion: 1,
        rooms: [{ stayPlace: "Hill Lodge", label: "Room 101", beds: 4, occupantKind: "learner" }],
        duties: [{ night: "2026-12-21", staffProfileIds: ["rp-1"] }],
      }).rooms,
    ).toHaveLength(1);

    expect(() =>
      TripRoomPlacementInputSchema.parse({
        tripVersion: 1,
        personKind: "learner",
        personRefId: "lrn-1",
        roomId: "room-1",
        fromNight: "2026-12-22",
        changeReason: "health_issue",
      }),
    ).toThrow();

    const view = TripStaysViewSchema.parse({
      tripId: "trip-1",
      tripVersion: 1,
      overnight: true,
      timeZone: "Asia/Kolkata",
      canManage: true,
      rooms: [
        {
          id: "room-1",
          position: 0,
          stayPlace: "Hill Lodge",
          label: "Room 101",
          beds: 4,
          occupantKind: "learner",
        },
      ],
      nights: [
        {
          night: "2026-12-21",
          dutyStaff: [{ staffProfileId: "rp-1", name: "Elena Ruiz" }],
          hasDuty: true,
          canCheck: true,
          rooms: [
            {
              roomId: "room-1",
              stayPlace: "Hill Lodge",
              label: "Room 101",
              beds: 4,
              occupantKind: "learner",
              occupants: [{ personKind: "learner", personRefId: "lrn-1", name: "Mia Patel" }],
            },
          ],
          unassignedLearners: [],
          nightCheck: null,
          morningCheck: null,
        },
      ],
      nightsWithoutDuty: [],
      uncheckedCount: 2,
      changeReasons: ["rebalance", "supervision", "maintenance", "family_request", "other"],
    });
    expect(view.nights[0]?.night).toBe("2026-12-21");
  });
});
