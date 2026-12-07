import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useShiftAssignments,
  useShifts,
  useStaffAttendanceDays,
  useStaffClockEvents,
} from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { ClockControl } from "./ClockControl";
import { scopeToStaff, TimeQueryState, useM49StaffName } from "./StaffPicker";

const WEEKDAY_KEY = {
  1: "m01.weekday.mon",
  2: "m01.weekday.tue",
  3: "m01.weekday.wed",
  4: "m01.weekday.thu",
  5: "m01.weekday.fri",
  6: "m01.weekday.sat",
  7: "m01.weekday.sun",
} as const;

const ATTENDANCE_STATUS_TONE = {
  present: "success",
  late: "warning",
  half_day: "info",
  absent: "danger",
  on_leave: "info",
  holiday: "neutral",
  weekly_off: "neutral",
} as const;

const GEOFENCE_TONE = {
  inside: "success",
  outside: "warning",
  not_checked: "neutral",
} as const;

function formatWorked(minutes: number, safeLocale: string, t: ReturnType<typeof useText>): string {
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (hours > 0 && rem > 0) {
    return t("m49.attendance.workedHoursMinutes", {
      hours: formatNumber(hours, safeLocale),
      minutes: formatNumber(rem, safeLocale),
    });
  }
  if (hours > 0) {
    return t("m49.attendance.workedHours", { hours: formatNumber(hours, safeLocale) });
  }
  return t("m49.attendance.workedMinutes", { minutes: formatNumber(rem, safeLocale) });
}

export interface AttendanceTabProps {
  readonly staffProfileId: string | null;
  readonly ownStaffProfileId: string | null;
}

/** Assigned shift, daily attendance (newest first), clock events and L2 own clock control. */
export function AttendanceTab({ staffProfileId, ownStaffProfileId }: AttendanceTabProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const dateTime = (instant: string) => formatDateTime(instant, { locale: safe, timeZone });
  const staffName = useM49StaffName();

  const shifts = useShifts();
  const assignments = useShiftAssignments(staffProfileId);
  const days = useStaffAttendanceDays(staffProfileId);
  const events = useStaffClockEvents(staffProfileId);

  const shiftLoading = !shifts.data || readFailed(shifts);
  const assignmentsLoading = !assignments.data || readFailed(assignments);

  const scopedAssignments = assignments.data
    ? [...scopeToStaff(assignments.data.items, staffProfileId, ownStaffProfileId)].sort(
        (a, b) =>
          (a.effectiveTo === null ? 0 : 1) - (b.effectiveTo === null ? 0 : 1) ||
          b.effectiveFrom.localeCompare(a.effectiveFrom),
      )
    : [];
  const currentShift =
    scopedAssignments[0] && shifts.data
      ? (shifts.data.items.find((row) => row.id === scopedAssignments[0]?.shiftId) ?? null)
      : null;

  const sortedDays = days.data
    ? [...scopeToStaff(days.data.items, staffProfileId, ownStaffProfileId)].sort((a, b) =>
        b.date.localeCompare(a.date),
      )
    : [];

  const sortedEvents = events.data
    ? [...scopeToStaff(events.data.items, staffProfileId, ownStaffProfileId)].sort((a, b) =>
        b.at.localeCompare(a.at),
      )
    : [];
  const isOwn = staffProfileId === null || staffProfileId === ownStaffProfileId;

  return (
    <div className="min-w-0 space-y-6">
      <ClockControl
        events={sortedEvents}
        isOwn={isOwn}
        ownStaffProfileId={ownStaffProfileId}
        loading={!events.data && !readFailed(events)}
      />
      <section className="space-y-3" aria-labelledby="m49-shift-title">
        <h2 id="m49-shift-title" className="text-section-title font-semibold text-text-primary">
          {t("m49.shift.title")}
        </h2>
        {shiftLoading ? (
          <TimeQueryState query={shifts} />
        ) : assignmentsLoading ? (
          <TimeQueryState query={assignments} />
        ) : !currentShift ? (
          <EmptyState title={t("m49.shift.empty")} />
        ) : (
          <div className="min-w-0 space-y-1 rounded-lg border border-border-default bg-bg-surface p-4">
            <h3 className="break-words font-semibold text-text-primary">{currentShift.name}</h3>
            <p className="text-body-sm text-text-secondary">
              {t("m49.shift.hours", { start: currentShift.startsAt, end: currentShift.endsAt })} ·{" "}
              {t("m49.shift.break", { minutes: formatNumber(currentShift.breakMinutes, safe) })}
            </p>
            <p className="break-words text-body-sm text-text-secondary">
              {t("m49.shift.weekdays", {
                days: [...currentShift.weekdays]
                  .sort((a, b) => a - b)
                  .map((day) => t(WEEKDAY_KEY[day as keyof typeof WEEKDAY_KEY]))
                  .join(", "),
              })}
            </p>
          </div>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="m49-days-title">
        <h2 id="m49-days-title" className="text-section-title font-semibold text-text-primary">
          {t("m49.attendance.title")}
        </h2>
        {!days.data || readFailed(days) ? (
          <TimeQueryState query={days} />
        ) : sortedDays.length === 0 ? (
          <EmptyState title={t("m49.attendance.empty")} />
        ) : (
          <ul aria-label={t("m49.attendance.label")} className="space-y-3">
            {sortedDays.map((day) => (
              <li
                key={`${day.staffProfileId}-${day.date}`}
                className="min-w-0 space-y-1 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">{calendarDate(day.date)}</h3>
                  <Badge tone={ATTENDANCE_STATUS_TONE[day.status]}>
                    {t(`m49.attendanceStatus.${camel(day.status)}`)}
                  </Badge>
                  {day.lateMinutes > 0 && (
                    <Badge tone="warning">
                      {t("m49.attendance.lateBy", { minutes: day.lateMinutes })}
                    </Badge>
                  )}
                </div>
                <p className="text-body-sm text-text-secondary">
                  {t("m49.attendance.firstIn", {
                    time: day.firstInAt ? dateTime(day.firstInAt) : t("m49.common.none"),
                  })}{" "}
                  ·{" "}
                  {t("m49.attendance.lastOut", {
                    time: day.lastOutAt ? dateTime(day.lastOutAt) : t("m49.common.none"),
                  })}
                </p>
                <p className="text-body-sm text-text-secondary">
                  {t("m49.attendance.worked", {
                    duration: formatWorked(day.workedMinutes, safe, t),
                  })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="m49-clock-title">
        <h2 id="m49-clock-title" className="text-section-title font-semibold text-text-primary">
          {t("m49.clock.title")}
        </h2>
        {!events.data || readFailed(events) ? (
          <TimeQueryState query={events} />
        ) : sortedEvents.length === 0 ? (
          <EmptyState title={t("m49.clock.empty")} />
        ) : (
          <ul aria-label={t("m49.clock.label")} className="space-y-3">
            {sortedEvents.map((event) => (
              <li
                key={event.id}
                className="min-w-0 space-y-1 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">
                    {t(`m49.clockKind.${camel(event.kind)}`)}
                  </h3>
                  <Badge tone="neutral">{t(`m49.clockMethod.${camel(event.method)}`)}</Badge>
                  <Badge tone={GEOFENCE_TONE[event.geofence]}>
                    {t(`m49.geofence.${camel(event.geofence)}`)}
                  </Badge>
                </div>
                <p className="text-body-sm text-text-secondary">{dateTime(event.at)}</p>
                {event.method === "manual" && event.recordedByStaffProfileId && (
                  <p className="break-words text-body-sm text-text-secondary">
                    {t("m49.clock.recordedBy", { name: staffName(event.recordedByStaffProfileId) })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
