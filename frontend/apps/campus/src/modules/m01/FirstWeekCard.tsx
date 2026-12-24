import type { AcademicCalendar, Campus, Institution } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { Badge, Banner, Card } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { todayIn } from "../m02/accessShared";
import { daysBetween, firstWeekOf } from "./calendarYears";

export interface FirstWeekCardProps {
  readonly year: AcademicCalendar;
  readonly institution: Institution;
  readonly campuses: readonly Campus[];
}

/** When teaching starts at each campus, counted from the campus's own day (D103), and what looks wrong. */
export function FirstWeekCard({ year, institution, campuses }: FirstWeekCardProps) {
  const t = useText();
  const { locale } = useRuntime();
  const { timeZone: own, weekendDays } = institution.locale;
  const { firstDay, holidayWeek, emptyPeriods } = firstWeekOf(year, weekendDays);
  const date =
    firstDay &&
    formatDate(firstDay, {
      locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
      calendar: year.displayCalendar,
      dateStyle: "full",
    });
  const warnings = [
    ...(firstDay === null ? [t("m01.firstWeek.none")] : []),
    ...(holidayWeek ? [t("m01.firstWeek.holidayWeek")] : []),
    ...(firstDay === null
      ? []
      : emptyPeriods.map((p) => t("m01.firstWeek.emptyPeriod", { name: p.name }))),
    ...campuses.flatMap(({ name, timeZone }) =>
      timeZone && timeZone !== own
        ? [t("m01.firstWeek.otherZone", { campus: name, zone: timeZone, own })]
        : [],
    ),
  ];

  return (
    <Card title={t("m01.firstWeek.heading")}>
      <div className="space-y-4">
        {warnings.length > 0 && (
          <Banner tone="warning" className="rounded-md border">
            <ul className="space-y-1">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </Banner>
        )}
        {campuses.length === 0 && (
          <p className="text-body-sm text-text-muted">{t("m01.firstWeek.noCampus")}</p>
        )}
        {firstDay && date && campuses.length > 0 && (
          <ul className="divide-y divide-border-default">
            {campuses.map((campus) => {
              const days = daysBetween(todayIn(campus.timeZone ?? own), firstDay);
              return (
                <li
                  key={campus.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="break-words text-body-sm font-medium text-text-primary">
                      {campus.name}
                    </p>
                    <p className="text-body-sm text-text-secondary">
                      {t("m01.firstWeek.date", { date })}
                    </p>
                  </div>
                  <Badge tone={days < 0 ? "success" : "info"}>
                    {days < 0 ? t("m01.firstWeek.started") : t("m01.firstWeek.inDays", { days })}
                  </Badge>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}
