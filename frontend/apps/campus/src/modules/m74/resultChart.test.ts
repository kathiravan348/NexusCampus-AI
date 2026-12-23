import type { ReportCell, ReportResult } from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { resultChart } from "./resultChart";

const columns: ReportResult["columns"] = [
  { field: "feeHead", type: "string", fn: null },
  { field: "currency", type: "string", fn: null },
  { field: "collectedMinor", type: "minor_units", fn: "sum" },
];
const result = (rows: ReportCell[][], rowCount = rows.length): ReportResult => ({
  columns,
  rows,
  run: { rowCount } as ReportResult["run"],
});
const fees = result([
  ["Tuition", "GBP", 100],
  ["Meals", "GBP", 50],
]);

describe("resultChart", () => {
  it("names a row by its groups and draws the first total", () => {
    expect(resultChart(fees, "bar")).toEqual({ kind: "bar", labelAt: [0], valueAt: 2 });
    expect(resultChart(result([["Tuition", "GBP", 100]]), "kpi")).not.toBeNull();
  });

  it.each<[string, ReportResult, "bar" | "pie" | "kpi" | "table"]>([
    ["a table", fees, "table"],
    ["one number out of two rows", fees, "kpi"],
    ["two currencies", result([...fees.rows, ["Trips", "EUR", 5]]), "bar"],
    ["a negative number", result([["Tuition", "GBP", -1]]), "bar"],
    ["a missing number", result([["Tuition", "GBP", null]]), "bar"],
    ["too many parts", result(Array.from({ length: 7 }, (_, i) => [String(i), "GBP", 1])), "pie"],
    ["only some of the rows", result(fees.rows, 900), "bar"],
    ["nothing", result([]), "bar"],
    ["no number", { ...fees, columns: columns.slice(0, 1), rows: [["Tuition"], ["Meals"]] }, "bar"],
  ])("draws no chart of %s", (_name, value, chart) => {
    expect(resultChart(value, chart)).toBeNull();
  });
});
