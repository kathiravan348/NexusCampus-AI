import type { ReportSchedule } from "@nexus/contracts";

const DAY = 86_400_000;

/** The clock of `timeZone` at `at`, written as if it were UTC. */
function wallClock(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(at);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  );
}

/** The first time after `now` at which the schedule is due, in its own time zone (summer time included). */
export function nextRunAt(
  schedule: Pick<ReportSchedule, "frequency" | "weekday" | "dayOfMonth" | "timeOfDay" | "timeZone">,
  now: string,
): string {
  const from = Date.parse(now);
  const [hours = 0, minutes = 0] = schedule.timeOfDay.split(":").map(Number);
  const today = Math.floor(wallClock(from, schedule.timeZone) / DAY) * DAY;
  // A month has at most 31 days, so the day after that is always enough.
  for (let day = 0; day <= 32; day += 1) {
    const midnight = today + day * DAY;
    const date = new Date(midnight);
    if (schedule.weekday !== null && date.getUTCDay() !== schedule.weekday) continue;
    if (schedule.dayOfMonth !== null && date.getUTCDate() !== schedule.dayOfMonth) continue;
    const wall = midnight + (hours * 60 + minutes) * 60_000;
    // Two steps settle the offset on days when the clocks change.
    let at = wall;
    for (let step = 0; step < 2; step += 1) at += wall - wallClock(at, schedule.timeZone);
    if (at > from) return new Date(at).toISOString();
  }
  throw new Error("A schedule is due at least once a month");
}
