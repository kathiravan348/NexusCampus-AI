import { formatDate, useText } from "@nexus/i18n";
import { useMe, useReportDatasets, useReportDefinitions } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { NewReport, OwnReportActions, useMayManageReports } from "./ReportEditor";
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
  const mayManage = useMayManageReports();
  const rows = reports.data?.items;
  const own = new Set(me.data?.roleProfiles.map((profile) => profile.id));
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m74.tab.reports")}</h2>
      {datasets.data && <NewReport datasets={datasets.data.items} />}
      {!rows ? (
        <TimeQueryState query={reports} />
      ) : !datasets.data ? (
        <TimeQueryState query={datasets} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m74.report.empty")} />
      ) : (
        <>
          <ul aria-label={t("m74.tab.reports")} className="space-y-3">
            {rows.map((report) => {
              const dataset = datasets.data.items.find((row) => row.code === report.datasetCode);
              return (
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
                  <RunReport key={report.updatedAt} id={report.id} name={report.name} />
                  <ExportReport
                    name={report.name}
                    id={report.id}
                    personal={usesPersonalData(report, datasets.data.items)}
                  />
                  {mayManage && dataset && own.has(report.ownerStaffProfileId) && (
                    <OwnReportActions report={report} dataset={dataset} />
                  )}
                </li>
              );
            })}
          </ul>
          {reports.data && <MoreRows page={reports.data} />}
        </>
      )}
    </section>
  );
}
