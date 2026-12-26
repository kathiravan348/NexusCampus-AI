import { describe, expect, it } from "vitest";
import { comparedDays, periodEnd, periodStart, reportLimits } from "./bi-view";

const total = [{ field: "collectedMinor", fn: "sum" as const }];
const filter = (op: "gte" | "lte" | "eq" | "between", value: string | string[]) => ({
  field: "date",
  op,
  value,
});

describe("Looking at a report", () => {
  it("starts a week on Monday and ends a month on its last day", () => {
    expect(periodStart("2026-12-06", "week")).toBe("2026-11-30");
    expect(periodStart("2026-12-07", "week")).toBe("2026-12-07");
    expect(periodEnd("2026-11-30", "week")).toBe("2026-12-06");
    expect(periodStart("2028-02-29", "month")).toBe("2028-02-01");
    expect(periodEnd("2028-02-01", "month")).toBe("2028-02-29");
    expect(periodEnd("2026-12-01", "month")).toBe("2026-12-31");
  });

  it("takes the narrowest first and last day, and compares only with both", () => {
    const filters = [filter("gte", "2026-12-01"), filter("between", ["2026-11-01", "2026-12-04"])];
    expect(reportLimits({ filters })).toEqual({ first: "2026-12-01", last: "2026-12-04" });
    expect(comparedDays({ filters, groupBy: [], aggregates: total })).toBe(4);
    expect(comparedDays({ filters, groupBy: [], aggregates: [] })).toBeNull();
    const open = [filter("gte", "2026-12-01")];
    expect(comparedDays({ filters: open, groupBy: [], aggregates: total })).toBeNull();
    const wrong = [filter("gte", "2026-12-05"), filter("lte", "2026-12-01")];
    expect(comparedDays({ filters: wrong, groupBy: [], aggregates: total })).toBeNull();
  });
});
