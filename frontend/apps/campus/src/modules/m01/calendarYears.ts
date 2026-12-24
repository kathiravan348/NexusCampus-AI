import type { AcademicCalendar, AcademicPeriod } from "@nexus/contracts";
import type { CalendarInput } from "@nexus/services";

/* Calendar dates are `YYYY-MM-DD` texts and compare as text; the sums below run in UTC, so no time zone shifts them. */
const DAY = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const text = (time: number) => new Date(time).toISOString().slice(0, 10);

export const addDays = (day: string, days: number) => text(at(day) + days * DAY);
export const daysBetween = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY);

/** The same date one year later; 29 February becomes 28 February. */
export function yearLater(day: string): string {
  const next = `${String(Number(day.slice(0, 4)) + 1).padStart(4, "0")}${day.slice(4)}`;
  return text(at(next.endsWith("-02-29") ? next.replace("-29", "-28") : next));
}

/** "2026-27" → "2027-28", "2026" → "2027"; a name without a year has no next name. */
export function nextYearName(name: string): string {
  const match = /^(\d{4})(?:(\D)(\d{4}|\d{2}))?$/.exec(name.trim());
  if (!match) return "";
  const [, first = "", separator, second] = match;
  const start = String(Number(first) + 1);
  if (!separator || !second) return start;
  const end = String((Number(second) + 1) % 10 ** second.length).padStart(second.length, "0");
  return `${start}${separator}${end}`;
}

/** An id only this calendar uses, as the calendar form makes them. */
export const newPeriodId = () => `per-${globalThis.crypto.randomUUID().slice(0, 8)}`;

/**
 * The year after `last`. Terms move by the same number of days as the first day of the year, so their lengths and the
 * breaks between them stay, also over a leap day; only a term that would pass the end of the year is cut there.
 */
export function nextYear(last: AcademicCalendar, copyPeriods: boolean): CalendarInput {
  const startsOn = yearLater(last.startsOn);
  const endsOn = yearLater(last.endsOn);
  const shift = daysBetween(last.startsOn, startsOn);
  const periods = copyPeriods
    ? last.periods.map((p) => {
        const end = addDays(p.endsOn, shift);
        return {
          ...p,
          id: newPeriodId(),
          startsOn: addDays(p.startsOn, shift),
          endsOn: end > endsOn ? endsOn : end,
        };
      })
    : [];
  return {
    academicYear: nextYearName(last.academicYear),
    startsOn,
    endsOn,
    periods,
    holidays: [],
    displayCalendar: last.displayCalendar,
  };
}

export interface FirstWeek {
  /** The first day inside a term that is neither a weekend day nor a holiday. */
  readonly firstDay: string | null;
  /** The first seven days of the first term have no teaching day. */
  readonly holidayWeek: boolean;
  readonly emptyPeriods: readonly AcademicPeriod[];
}

/** `weekendDays`: 0 = Sunday … 6 = Saturday. A year without terms (rolling institutes) counts as one term. */
export function firstWeekOf(year: CalendarInput, weekendDays: readonly number[]): FirstWeek {
  const holidays = new Set(year.holidays.map((h) => h.date));
  const firstTeachingDay = (from: string, to: string): string | null => {
    for (let day = from; day <= to; day = addDays(day, 1)) {
      if (!weekendDays.includes(new Date(at(day)).getUTCDay()) && !holidays.has(day)) return day;
    }
    return null;
  };
  const periods = [...year.periods].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const ranges = periods.length > 0 ? periods : [year];
  const firsts = ranges.map((r) => firstTeachingDay(r.startsOn, r.endsOn));
  const firstDay = firsts.find((day) => day !== null) ?? null;
  const start = ranges[0]?.startsOn ?? year.startsOn;
  return {
    firstDay,
    holidayWeek: firstDay !== null && daysBetween(start, firstDay) >= 7,
    emptyPeriods: periods.filter((_, index) => firsts[index] === null),
  };
}

/** The year that runs on `today`, else the next one to come, else the last one. */
export function currentYear(
  years: readonly AcademicCalendar[],
  today: string,
): AcademicCalendar | null {
  return years.find((y) => y.endsOn >= today) ?? years[years.length - 1] ?? null;
}
