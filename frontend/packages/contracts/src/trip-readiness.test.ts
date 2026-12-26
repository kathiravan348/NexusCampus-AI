import { describe, expect, it } from "vitest";
import { TripMessagesSchema, TripReadinessSchema } from "./trip-readiness";

const consent = {
  code: "consent",
  safety: true,
  state: "open",
  openCount: 1,
  people: [{ kind: "learner", refId: "lrn-1", name: "Mia" }],
  waivedCount: null,
};
const view = {
  tripId: "trip-1",
  tripVersion: 2,
  tripStatus: "open_for_consent",
  ready: false,
  items: [consent],
  consentVersions: [
    { version: 2, givenCount: 0, waiting: [{ learnerId: "lrn-1", name: "Mia", state: "missing" }] },
  ],
};

describe("trip readiness contract (NEX-837)", () => {
  it("is ready only without an open safety item", () => {
    expect(TripReadinessSchema.safeParse(view).success).toBe(true);
    expect(TripReadinessSchema.safeParse({ ...view, ready: true }).success).toBe(false);
    const cost = { ...consent, code: "cost", safety: false, openCount: null, people: [] };
    expect(TripReadinessSchema.safeParse({ ...view, ready: true, items: [cost] }).success).toBe(
      true,
    );
  });

  it("never lets money or a contact number count as a safety item", () => {
    const cost = { ...consent, code: "cost" };
    expect(TripReadinessSchema.safeParse({ ...view, items: [cost] }).success).toBe(false);
  });

  it("carries no place or trip detail in a family message", () => {
    const item = {
      id: "tmg-1",
      learnerId: "lrn-1",
      name: "Mia",
      kind: "left",
      countedAt: "2026-12-20T07:00:00Z",
    };
    expect(TripMessagesSchema.safeParse({ tripId: "trip-1", items: [item] }).success).toBe(true);
    const placed = { ...item, place: "Museum" };
    expect(TripMessagesSchema.safeParse({ tripId: "trip-1", items: [placed] }).success).toBe(false);
  });
});
