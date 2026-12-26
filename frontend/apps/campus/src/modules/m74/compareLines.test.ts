import type { ReportResult } from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { compareLines } from "./compareLines";

const result = {
  run: { rowCount: 2 },
  columns: [
    { field: "classGroup", type: "string", fn: null },
    { field: "learnerCount", type: "integer", fn: "sum" },
  ],
  rows: [
    ["A", 3],
    ["B", 4],
  ],
} as unknown as ReportResult;
const days = { firstDay: "2026-12-01", lastDay: "2026-12-01" };

describe("compareLines", () => {
  it("puts the same lines together and keeps those that only the days before had", () => {
    const before = {
      ...days,
      rowCount: 2,
      rows: [
        ["B", 1],
        ["C", 9],
      ],
    };
    expect(compareLines(result, before)).toEqual([
      { row: ["A", 3], now: true, before: null },
      { row: ["B", 4], now: true, before: ["B", 1] },
      { row: ["C", 9], now: false, before: ["C", 9] },
    ]);
  });

  it("compares nothing when lines are missing", () => {
    expect(compareLines(result, null)).toBeNull();
    expect(compareLines(result, { ...days, rowCount: 501, rows: [["B", 1]] })).toBeNull();
  });
});
