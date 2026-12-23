import { formatDate, useText } from "@nexus/i18n";
import { useMe, useReportDatasets, useReportDefinitions } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { ExportReport } from "./ReportFiles";
import { RunReport } from "./RunReport";
import { card, MoreRows, ReportShape, useFormatLocale, usesPersonalData } from "./shared";

/** Reports the viewer owns or that are shared with their role, on data they may read (D239). */
export function ReportsTab() {
  const t = useText();
  const { locale, timeZone } = useFormatLocale();
  const me = useMe();
  const datasets = useReportDatasets();
  const reports = useReportDefinitions();
  const rows = reports.data?.items;
  const own = new Set(me.data?.roleProfiles.map((profile) => profile.id));
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m74.tab.reports")}</h2>
      {!rows ? (
        <TimeQueryState query={reports} />
      ) : !datasets.data ? (
        <TimeQueryState query={datasets} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m74.report.empty")} />
      ) : (
        <>
          <ul aria-label={t("m74.tab.reports")} className="space-y-3">
            {rows.map((report) => (
              <li key={report.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">{report.name}</h3>
                  <Badge>
                    {t(
                      report.visibility === "private"
                        ? "m74.report.private"
                        : own.has(report.ownerStaffProfileId)
                          ? "m74.report.shared"
                          : "m74.report.sharedWithYou",
                    )}
                  </Badge>
                  {usesPersonalData(report, datasets.data.items) && (
                    <Badge tone="warning">{t("m74.report.personal")}</Badge>
                  )}
                </div>
                <ReportShape report={report} />
                <p className="text-body-sm text-text-secondary">
                  {t("m74.report.updated", {
                    date: formatDate(report.updatedAt, { locale, timeZone }),
                  })}
                </p>
                <RunReport id={report.id} name={report.name} />
                <ExportReport
                  id={report.id}
                  personal={usesPersonalData(report, datasets.data.items)}
                />
              </li>
            ))}
          </ul>
          {reports.data && <MoreRows page={reports.data} />}
        </>
      )}
    </section>
  );
}
