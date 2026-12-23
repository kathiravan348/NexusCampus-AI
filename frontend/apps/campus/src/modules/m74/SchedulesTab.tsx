import type { ReportSchedule } from "@nexus/contracts";
import { formatDateTime, formatNumber, useText } from "@nexus/i18n";
import { useReportSchedules } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { ScheduleSwitch } from "./ScheduleSwitch";
import { card, MoreRows, useFormatLocale, useReportName } from "./shared";

/** Schedules of the reports the viewer may open. Mounted only with `m74.schedules.manage`. */
export function SchedulesTab() {
  const t = useText();
  const { locale } = useFormatLocale();
  const reportName = useReportName();
  const query = useReportSchedules();
  const rows = query.data?.items;

  const when = (row: ReportSchedule) => {
    const time = row.timeOfDay;
    if (row.weekday !== null) {
      // 4 January 2026 is a Sunday; weekday 0 is Sunday.
      const day = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(
        new Date(Date.UTC(2026, 0, 4 + row.weekday)),
      );
      return t("m74.schedule.weekly", { day, time });
    }
    if (row.dayOfMonth !== null) {
      return t("m74.schedule.monthly", { day: formatNumber(row.dayOfMonth, locale), time });
    }
    return t("m74.schedule.daily", { time });
  };

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m74.tab.schedules")}</h2>
      <p className="text-text-secondary">{t("m74.schedule.intro")}</p>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m74.schedule.empty")} />
      ) : (
        <>
          <ul aria-label={t("m74.tab.schedules")} className="space-y-3">
            {rows.map((row) => (
              <li key={row.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">{reportName(row.reportId)}</h3>
                  <Badge>{row.format.toUpperCase()}</Badge>
                  <Badge tone={row.active ? "success" : "neutral"}>
                    {t(row.active ? "m74.schedule.active" : "m74.schedule.paused")}
                  </Badge>
                </div>
                <p>{when(row)}</p>
                <p className="text-body-sm text-text-secondary">
                  {t("m74.schedule.timeZone", { zone: row.timeZone })}
                </p>
                <p>
                  {t("m74.schedule.recipients", {
                    count: formatNumber(row.recipientStaffProfileIds.length, locale),
                  })}
                </p>
                {row.nextRunAt !== null && (
                  <p>
                    {t("m74.schedule.next", {
                      time: formatDateTime(row.nextRunAt, { locale, timeZone: row.timeZone }),
                    })}
                  </p>
                )}
                <ScheduleSwitch row={row} />
              </li>
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}
