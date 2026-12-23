import { describe, expect, it } from "vitest";
import { BI_DATASETS } from "../fixtures";
import type { BiRow } from "../fixtures/bi-rows";
import { runReport } from "./report-engine";

const fees = BI_DATASETS.find((row) => row.code === "fee_collections")!;
const rows: readonly BiRow[] = [
  { date: "2026-12-01", feeHead: "Tuition", currency: "GBP", collectedMinor: 100 },
  { date: "2026-12-02", feeHead: "Tuition", currency: "GBP", collectedMinor: 101 },
  { date: "2026-12-02", feeHead: "Tuition", currency: "INR", collectedMinor: 5 },
  { date: "2026-12-03", feeHead: "Books", currency: "GBP", collectedMinor: null },
];
const shape = { columns: ["feeHead"], filters: [], groupBy: [], aggregates: [], sort: [] };

describe("runReport", () => {
  it("never adds up two currencies, and rounds a mean of money to whole units", () => {
    const { columns, rows: result } = runReport(
      {
        ...shape,
        groupBy: ["feeHead"],
        aggregates: [
          { field: "collectedMinor", fn: "sum" },
          { field: "collectedMinor", fn: "avg" },
          { field: "collectedMinor", fn: "count" },
        ],
        sort: [{ field: "feeHead", direction: "desc" }],
      },
      fees,
      rows,
    );
    expect(columns.map((column) => column.field).slice(0, 2)).toEqual(["feeHead", "currency"]);
    expect(columns.at(-1)).toEqual({ field: "collectedMinor", type: "integer", fn: "count" });
    expect(result).toEqual([
      ["Tuition", "GBP", 201, 101, 2],
      ["Tuition", "INR", 5, 5, 1],
      ["Books", "GBP", null, null, 0],
    ]);
  });

  it.each([
    [{ field: "date", op: "gte", value: "2026-12-02" }, 3],
    [{ field: "date", op: "lte", value: "2026-12-01" }, 1],
    [{ field: "date", op: "between", value: ["2026-12-01", "2026-12-02"] }, 3],
    [{ field: "feeHead", op: "in", value: ["Books"] }, 1],
    [{ field: "feeHead", op: "eq", value: "Tuition" }, 3],
    [{ field: "feeHead", op: "neq", value: "Tuition" }, 1],
    [{ field: "collectedMinor", op: "is_null", value: null }, 1],
    [{ field: "collectedMinor", op: "gte", value: 0 }, 3],
  ] as const)("filters by %j", (filter, count) => {
    const report = { ...shape, filters: [{ ...filter, value: structuredClone(filter.value) }] };
    expect(runReport(report as Parameters<typeof runReport>[0], fees, rows).rows).toHaveLength(
      count,
    );
  });

  it("refuses a field that is not open to the viewer", () => {
    const open = { ...fees, fields: fees.fields.filter((f) => f.sensitivity !== "restricted") };
    const report = { ...shape, columns: ["feesOutstandingMinor"] };
    expect(() => runReport(report, open, rows)).toThrow(/not open/);
  });
});
