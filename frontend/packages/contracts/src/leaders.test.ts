import { it, expect } from "vitest";
import { LeaderSetupSchema, LeaderList, LeaderProposal } from "./leaders";
it("excludes contact and pickup fields and requires age for a leader", () => {
  expect(LeaderSetupSchema.safeParse({ leaderId: "a", minimumAge: null }).success).toBe(false);
  const rider = { id: "id", name: "Sample", stop: "A", events: ["boarded"] };
  const list = { id: "trip", date: "2026-12-25", riders: [rider] };
  expect(LeaderList.safeParse(list).success).toBe(true);
  for (const key of ["phone", "address", "pickup", "health"])
    expect(
      LeaderList.safeParse({ ...list, riders: [{ ...rider, [key]: "private" }] }).success,
    ).toBe(false);
  expect(
    LeaderProposal.safeParse({
      tripId: "trip",
      riderId: "id",
      event: "absent",
      at: "2026-12-25T10:00:00Z",
      clientId: crypto.randomUUID(),
    }).success,
  ).toBe(false);
});
