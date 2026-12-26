import { describe, expect, it } from "vitest";
import { FigureSeriesSchema, HomeFigureSchema } from "./figures";

const fees = {
  code: "feesMonth",
  moduleId: "M18",
  value: 250000,
  unit: "minor_units",
  currency: "INR",
  previous: null,
  on: null,
  missing: 0,
  href: "/fees",
};

describe("Home figures contract", () => {
  it("accepts a sum of money with its currency", () => {
    expect(HomeFigureSchema.parse(fees)).toEqual(fees);
  });

  it.each([
    ["money without a currency", { currency: null }],
    ["a currency on a count", { unit: "count" }],
    ["a person", { learnerId: "lrn-1" }],
    ["an outside link", { href: "//example.com" }],
    ["an unknown figure", { code: "health" }],
  ])("refuses %s", (_name, change) => {
    expect(HomeFigureSchema.safeParse({ ...fees, ...change }).success).toBe(false);
  });

  it("refuses a trend without points", () => {
    const series = { code: "attendanceDays", moduleId: "M17", unit: "percent", currency: null };
    const point = { on: "2026-12-24", value: 91.5 };
    expect(FigureSeriesSchema.safeParse({ ...series, points: [point] }).success).toBe(true);
    expect(FigureSeriesSchema.safeParse({ ...series, points: [] }).success).toBe(false);
  });
});
