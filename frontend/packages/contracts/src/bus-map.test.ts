import { expect, it } from "vitest";
import { LiveBusSchema } from "./bus-map";

const bus = {
  tripId: "t",
  route: "North",
  plate: "AB 1",
  at: null,
  latitude: null,
  longitude: null,
  silent: true,
  delayMinutes: null,
  late: false,
  stops: [],
};

it("accepts a bus that has sent nothing yet and refuses anything about riders", () => {
  expect(LiveBusSchema.parse(bus)).toEqual(bus);
  expect(LiveBusSchema.safeParse({ ...bus, learnerId: "l" }).success).toBe(false);
  expect(LiveBusSchema.safeParse({ ...bus, latitude: 91 }).success).toBe(false);
});
