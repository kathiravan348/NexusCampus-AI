import { expect, it } from "vitest";
import { DutyChangeSchema, ReaderDutySchema } from "./reader-duties";
it("validates an unassigned reader and separates reviews from transfers", () => {
  const base = { version: 0, deviceId: "reader" };
  expect(
    ReaderDutySchema.parse({
      ...base,
      name: "North",
      holder: null,
      backups: [],
      mine: false,
      canTake: false,
      manage: true,
      candidates: [],
      people: [],
      scans: [],
      recent: [],
    }).version,
  ).toBe(0);
  expect(DutyChangeSchema.safeParse({ ...base, action: "handover" }).success).toBe(false);
  expect(
    DutyChangeSchema.safeParse({
      ...base,
      action: "assign",
      targetId: "teacher",
      backups: ["teacher"],
    }).success,
  ).toBe(false);
  expect(
    DutyChangeSchema.safeParse({ ...base, action: "missed", linkId: "p", day: "2026-01-03" })
      .success,
  ).toBe(true);
});
