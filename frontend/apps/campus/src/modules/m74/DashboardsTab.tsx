import type { DashboardTile } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useReportDashboards } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { RunReport } from "./RunReport";
import { card, MoreRows, useReportName } from "./shared";

const CHART_KEY = {
  table: "m74.chart.table",
  bar: "m74.chart.bar",
  line: "m74.chart.line",
  kpi: "m74.chart.kpi",
  pie: "m74.chart.pie",
} as const satisfies Readonly<Record<DashboardTile["chart"], MessageKey>>;

/** Each dashboard with its reports. A result is a table for now; it is fetched only when somebody asks (D263). */
export function DashboardsTab() {
  const t = useText();
  const reportName = useReportName();
  const query = useReportDashboards();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m74.tab.dashboards")}</h2>
      <p className="text-text-secondary">{t("m74.dashboard.intro")}</p>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m74.dashboard.empty")} />
      ) : (
        <>
          <ul aria-label={t("m74.tab.dashboards")} className="space-y-3">
            {rows.map((row) => (
              <li key={row.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">{row.name}</h3>
                  <Badge>
                    {t(row.visibility === "private" ? "m74.report.private" : "m74.report.shared")}
                  </Badge>
                </div>
                {row.tiles.length === 0 ? (
                  <p>{t("m74.dashboard.noTiles")}</p>
                ) : (
                  <ul className="grid gap-2 md:grid-cols-2">
                    {[...row.tiles]
                      .sort((a, b) => a.y - b.y || a.x - b.x)
                      .map((tile) => (
                        <li
                          key={tile.id}
                          className="min-w-0 rounded-md border border-border-default p-3"
                        >
                          <p className="font-medium">{reportName(tile.reportId)}</p>
                          <p className="text-body-sm text-text-secondary">
                            {t(CHART_KEY[tile.chart])}
                          </p>
                          <RunReport id={tile.reportId} name={reportName(tile.reportId)} />
                        </li>
                      ))}
                  </ul>
                )}
                <p className="text-body-sm text-text-secondary">
                  {row.embed.enabled
                    ? t("m74.dashboard.embed", { sites: row.embed.allowedOrigins.join(" · ") })
                    : t("m74.dashboard.noEmbed")}
                </p>
              </li>
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}
