import { BI_DATASETS, BI_REPORT_DEFINITIONS } from "@nexus/mocks";
import type { ReportInput } from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { toForm, toInput } from "./reportForm";

const fees = BI_DATASETS.find((row) => row.code === "fee_collections")!;
const report: ReportInput = {
  name: "Fees",
  datasetCode: "fee_collections",
  columns: ["feeHead", "collectedMinor"],
  groupBy: ["feeHead"],
  aggregates: [{ field: "collectedMinor", fn: "sum" }],
  filters: [{ field: "date", op: "gte", value: "2026-12-01" }],
  sort: [{ field: "feeHead", direction: "asc" }],
};

describe("report form", () => {
  it("holds every demo report without losing a part", () => {
    for (const row of BI_REPORT_DEFINITIONS) {
      const dataset = BI_DATASETS.find((item) => item.code === row.datasetCode)!;
      expect(toForm(row, dataset), row.id).not.toBeNull();
    }
  });

  it.each<[string, Partial<ReportInput>]>([
    ["another filter", { filters: [{ field: "feeHead", op: "eq", value: "Tuition" }] }],
    ["the same filter twice", { filters: [report.filters[0]!, report.filters[0]!] }],
    [
      "two totals of one field",
      {
        aggregates: [
          { field: "collectedMinor", fn: "sum" },
          { field: "collectedMinor", fn: "avg" },
        ],
      },
    ],
    [
      "two sort steps",
      {
        sort: [
          { field: "feeHead", direction: "asc" },
          { field: "collectedMinor", direction: "asc" },
        ],
      },
    ],
    ["groups without a total", { columns: ["feeHead"], aggregates: [] }],
  ])("refuses to edit a report with %s", (_name, change) => {
    expect(toForm({ ...report, ...change }, fees)).toBeNull();
  });

  it("makes a plain list without totals, and refuses what cannot be saved", () => {
    const form = toForm(report, fees)!;
    expect(toInput({ ...form, uses: { feeHead: "show" } }, fees)).toMatchObject({
      columns: ["feeHead"],
      groupBy: [],
      aggregates: [],
    });
    expect(
      toInput({ ...form, uses: { currency: "show", feeHead: "show" } }, fees)?.columns,
    ).toEqual(["currency", "feeHead"]);
    expect(toInput({ ...form, uses: {} }, fees)).toBeNull();
    expect(toInput({ ...form, name: " " }, fees)).toBeNull();
    expect(toInput({ ...form, to: "2026-11-30" }, fees)).toBeNull();
  });
});
