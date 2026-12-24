import type { AcademicCalendar } from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { currentYear, daysBetween, firstWeekOf, nextYear, nextYearName } from "./calendarYears";

const term = (id: string, name: string, startsOn: string, endsOn: string) => ({
  id,
  kind: "term" as const,
  name,
  startsOn,
  endsOn,
});
const YEAR: AcademicCalendar = {
  id: "cal-1",
  tenantId: "ten-1",
  institutionId: "ins-1",
  academicYear: "2026-27",
  startsOn: "2026-06-01",
  endsOn: "2027-03-31",
  periods: [
    term("a", "Term 1", "2026-06-01", "2026-09-30"),
    term("b", "Term 2", "2026-10-12", "2027-02-28"),
    term("c", "Term 3", "2027-03-01", "2027-03-20"),
  ],
  holidays: [{ date: "2026-08-15", name: "Independence Day" }],
  displayCalendar: "gregory",
};
const lengths = (y: Pick<AcademicCalendar, "periods">) =>
  y.periods.map((p) => daysBetween(p.startsOn, p.endsOn));

describe("nextYear", () => {
  it("keeps term names and lengths, also over a leap day, and leaves the holidays out", () => {
    let year = YEAR;
    for (const name of ["2027-28", "2028-29"]) {
      const next = nextYear(year, true);
      expect(next.academicYear).toBe(name);
      expect(next.periods.map((p) => p.name)).toEqual(["Term 1", "Term 2", "Term 3"]);
      expect(lengths(next)).toEqual(lengths(year));
      expect(next.holidays).toEqual([]);
      expect(new Set([...next.periods, ...year.periods].map((p) => p.id)).size).toBe(6);
      year = { ...year, ...next };
    }
    expect([year.startsOn, year.endsOn]).toEqual(["2028-06-01", "2029-03-31"]);
  });

  it("starts empty without the copy, moves 29 February and never passes the end of the year", () => {
    expect(nextYear(YEAR, false).periods).toEqual([]);
    const leap = { ...YEAR, startsOn: "2028-01-01", endsOn: "2028-12-31" };
    const whole = nextYear(
      { ...leap, periods: [term("a", "All", "2028-01-01", "2028-12-31")] },
      true,
    );
    expect([whole.startsOn, whole.endsOn]).toEqual(["2029-01-01", "2029-12-31"]);
    expect(whole.periods[0]?.endsOn).toBe("2029-12-31");
    expect(nextYear({ ...YEAR, startsOn: "2028-02-29" }, false).startsOn).toBe("2029-02-28");
  });

  it("names the next year in the same style", () => {
    expect(
      ["2026", "2026-27", "2026/2027", "1999-00", "2098-99", "Batch A"].map(nextYearName),
    ).toEqual(["2027", "2027-28", "2027/2028", "2000-01", "2099-00", ""]);
  });
});

describe("firstWeekOf", () => {
  it("skips weekends and holidays, and warns about a holiday week and an empty term", () => {
    // 1 June 2026 is a Monday.
    expect(firstWeekOf(YEAR, [0])).toEqual({
      firstDay: "2026-06-01",
      holidayWeek: false,
      emptyPeriods: [],
    });
    const days = Array.from({ length: 7 }, (_, i) => ({
      date: `2026-06-0${i + 1}`,
      name: "Break",
    }));
    const late = firstWeekOf({ ...YEAR, holidays: days }, [0]);
    expect([late.firstDay, late.holidayWeek]).toEqual(["2026-06-08", true]);
    const weekendOnly = term("w", "Weekend", "2026-06-06", "2026-06-07");
    const empty = firstWeekOf({ ...YEAR, periods: [weekendOnly, YEAR.periods[1]!] }, [0, 6]);
    expect(empty.emptyPeriods.map((p) => p.name)).toEqual(["Weekend"]);
    expect(empty.firstDay).toBe("2026-10-12");
  });

  it("uses the whole year without terms, and finds no day when every day is a weekend day", () => {
    expect(firstWeekOf({ ...YEAR, periods: [] }, [1]).firstDay).toBe("2026-06-02");
    expect(firstWeekOf(YEAR, [0, 1, 2, 3, 4, 5, 6]).firstDay).toBeNull();
  });
});

describe("currentYear", () => {
  it("takes the running year, then the next one, then the last", () => {
    const later = { ...YEAR, id: "cal-2", startsOn: "2027-06-01", endsOn: "2028-03-31" };
    const pick = (day: string) => currentYear([YEAR, later], day)?.id;
    expect([pick("2026-07-01"), pick("2027-04-10"), pick("2030-01-01")]).toEqual([
      "cal-1",
      "cal-2",
      "cal-2",
    ]);
    expect(currentYear([], "2026-07-01")).toBeNull();
  });
});
