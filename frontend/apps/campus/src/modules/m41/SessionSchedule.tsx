import type { ClassSession } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useCatalogueCourses,
  useClassSessions,
  useMe,
  useStaffProfileNames,
} from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useCallback, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { SessionBookings } from "./SessionBookings";

const STATUS_TONE = { scheduled: "info", done: "success", cancelled: "warning" } as const;

/** Calendar day (`YYYY-MM-DD`) of an instant in the institution's time zone. */
export function dayIn(timeZone: string, instant: Date): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

function dayBefore(date: string): string {
  const previous = new Date(`${date}T00:00:00Z`);
  previous.setUTCDate(previous.getUTCDate() - 1);
  return previous.toISOString().slice(0, 10);
}

/** Name of a member of staff; families, and everyone while the name is on its way, read "Staff member". */
export function useStaffName() {
  const t = useText();
  const me = useMe().data;
  const nameOf = useStaffProfileNames();
  return useCallback(
    (id: string) => {
      const own = me?.roleProfiles.some((row) => row.id === id && row.personId === me.person.id);
      return own ? me!.person.legalName : (nameOf(id) ?? t("m41.sessions.staff"));
    },
    [me, nameOf, t],
  );
}

/** Upcoming (from today) or past (up to yesterday) class sessions, in the institution's time zone. */
export function SessionSchedule() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const [when, setWhen] = useState<"upcoming" | "past">("upcoming");
  const [open, setOpen] = useState<ClassSession | null>(null);
  const today = dayIn(timeZone, new Date());
  const sessions = useClassSessions(
    when === "upcoming" ? today : null,
    when === "past" ? dayBefore(today) : null,
  );
  const courses = useCatalogueCourses();
  const staffName = useStaffName();
  const time = (instant: string) => formatDateTime(instant, { locale: safe, timeZone });
  const courseName = (id: string) =>
    courses.data?.items.find((row) => row.id === id)?.name ?? t("m41.sessions.unknownCourse");

  if (open)
    return (
      <div className="space-y-4">
        <Button variant="secondary" className="min-h-11" onClick={() => setOpen(null)}>
          {t("m41.bookings.back")}
        </Button>
        <SessionBookings
          session={open}
          title={t("m41.bookings.title", {
            course: courseName(open.courseId),
            start: time(open.startsAt),
          })}
        />
      </div>
    );

  const rows = [...(sessions.data?.items ?? [])].sort((a, b) =>
    when === "upcoming"
      ? a.startsAt.localeCompare(b.startsAt)
      : b.startsAt.localeCompare(a.startsAt),
  );

  return (
    <div className="space-y-4">
      <div role="group" aria-label={t("m41.sessions.when")} className="flex flex-wrap gap-2">
        {(["upcoming", "past"] as const).map((value) => (
          <Button
            key={value}
            variant={when === value ? "primary" : "secondary"}
            className="min-h-11"
            aria-pressed={when === value}
            onClick={() => setWhen(value)}
          >
            {t(`m41.sessions.${value}`)}
          </Button>
        ))}
      </div>
      {!sessions.data || readFailed(sessions) ? (
        <LoadState {...(sessions.isError && { retry: sessions.refetch })} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={t(when === "upcoming" ? "m41.sessions.noneUpcoming" : "m41.sessions.nonePast")}
        />
      ) : (
        <ul aria-label={t("m41.sessions.label")} className="space-y-3">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex flex-col gap-3 rounded-lg border border-border-default bg-bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <h2 id={`m41-session-${row.id}`} className="break-words font-semibold">
                  {courseName(row.courseId)}
                </h2>
                <p className="text-body-sm">
                  {t("m41.sessions.time", { start: time(row.startsAt), end: time(row.endsAt) })}
                </p>
                <p className="break-words text-body-sm text-text-secondary">
                  {t("m41.sessions.meta", {
                    teacher: staffName(row.staffProfileId),
                    capacity: row.capacity,
                  })}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Badge tone="neutral">{t(`m41.sessionKind.${camel(row.kind)}`)}</Badge>
                  <Badge tone={STATUS_TONE[row.status]}>
                    {t(`m41.sessionStatus.${row.status}`)}
                  </Badge>
                </div>
              </div>
              <Button
                variant="secondary"
                className="min-h-11 shrink-0"
                aria-describedby={`m41-session-${row.id}`}
                onClick={() => setOpen(row)}
              >
                {t("m41.sessions.open")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
