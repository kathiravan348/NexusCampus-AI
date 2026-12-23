import type { ReportRun } from "@nexus/contracts";
import { formatDateTime, formatNumber, useText } from "@nexus/i18n";
import { useReportRuns } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { ReportFileButton } from "./ReportFiles";
import { card, MoreRows, useFormatLocale, useReportName } from "./shared";

const STATUS = {
  queued: { key: "m74.runStatus.queued", tone: "neutral" },
  running: { key: "m74.runStatus.running", tone: "info" },
  succeeded: { key: "m74.runStatus.succeeded", tone: "success" },
  failed: { key: "m74.runStatus.failed", tone: "danger" },
} as const satisfies Readonly<Record<ReportRun["status"], object>>;

/** The viewer's own runs only (D239 point 3). */
export function RunsTab() {
  const t = useText();
  const { locale, timeZone } = useFormatLocale();
  const reportName = useReportName();
  const query = useReportRuns();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m74.tab.runs")}</h2>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m74.run.empty")} />
      ) : (
        <>
          <ul aria-label={t("m74.tab.runs")} className="space-y-3">
            {rows.map((run) => (
              <li key={run.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">{reportName(run.reportId)}</h3>
                  <Badge>
                    {run.format === "screen" ? t("m74.format.screen") : run.format.toUpperCase()}
                  </Badge>
                  <Badge tone={STATUS[run.status].tone}>{t(STATUS[run.status].key)}</Badge>
                </div>
                <p className="text-body-sm text-text-secondary">
                  {t("m74.run.asked", {
                    time: formatDateTime(run.createdAt, { locale, timeZone }),
                  })}
                </p>
                {run.rowCount !== null && (
                  <p>{t("m74.run.rows", { count: formatNumber(run.rowCount, locale) })}</p>
                )}
                {run.status === "failed" && <p>{t("m74.run.failed")}</p>}
                <ReportFileButton run={run} />
              </li>
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}
