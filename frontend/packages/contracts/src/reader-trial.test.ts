import { expect, it } from "vitest";
import { ReaderTrialSchema } from "./reader-trial";
it("keeps trial evidence separate from reasons", () => {
  const row = {
    linkId: "student",
    name: "A",
    day: "2026-12-04",
    marks: ["late"],
    taps: [],
    finding: "missed",
    repeated: false,
  };
  expect(ReaderTrialSchema.parse(row)).toEqual(row);
  expect(ReaderTrialSchema.safeParse({ ...row, note: "hidden" }).success).toBe(false);
});
