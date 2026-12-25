import type { AcademicCalendar } from "@nexus/contracts";

export const today = () => new Date().toISOString().slice(0, 10);

/** Days left until a time, counting the last part of a day as a day. */
export const daysUntil = (time: string) => Math.ceil((Date.parse(time) - Date.now()) / 86_400_000);

/** The year that runs today (else the last one that started) and the one after it. */
export function yearPair(years: readonly AcademicCalendar[], day = today()) {
  const sorted = [...years].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const started = sorted.filter((row) => row.startsOn <= day);
  const from = started[started.length - 1] ?? sorted[0];
  return { from, to: sorted.find((row) => from && row.startsOn > from.startsOn) };
}
