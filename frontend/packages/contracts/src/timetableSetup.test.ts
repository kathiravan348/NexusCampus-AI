import { it, expect } from "vitest";
import { RoomInputSchema, BellScheduleInputSchema } from "./timetable";
const firstPeriod = { code: "A", label: "Morning", start: "08:00", end: "08:45", isBreak: false };
const labRoom = {
  institutionId: "ins-example",
  campusId: null,
  code: "LAB",
  name: "Science",
  kind: "lab",
  capacity: 30,
};
it("validates setup inputs before posting", () => {
  const { institutionId, campusId, kind, code, name, capacity } = labRoom;
  expect(
    RoomInputSchema.safeParse({ institutionId, campusId, kind, code, name, capacity }).success,
  ).toBe(true);
  const schedule = { institutionId, name, periods: [firstPeriod] };
  expect(BellScheduleInputSchema.safeParse(schedule).success).toBe(true);
  expect(
    BellScheduleInputSchema.safeParse({
      ...schedule,
      periods: [firstPeriod, { ...firstPeriod, code: "B" }],
    }).success,
  ).toBe(false);
});
