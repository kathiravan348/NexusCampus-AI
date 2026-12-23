import type { EsgCarbonReport, EsgReportDraftSuggestion } from "@nexus/contracts";
import { getDirection, useText } from "@nexus/i18n";
import { useEsgCarbonReports, useEsgReportDrafts } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { MakeReport, ReportActions } from "./ReportActions";
import { DecideText } from "./ReportText";
import { ACTIVITY_KEY, card, MoreRows, UNIT_KEY, useFormats, useInstitutionName } from "./shared";

const STATUS = {
  draft: { key: "m81.reportStatus.draft", tone: "warning" },
  approved: { key: "m81.reportStatus.approved", tone: "success" },
  withdrawn: { key: "m81.reportStatus.withdrawn", tone: "danger" },
} as const satisfies Readonly<Record<EsgCarbonReport["status"], object>>;

const DECISION = {
  pending: { key: "m81.decision.pending", tone: "warning" },
  accepted: { key: "m81.decision.accepted", tone: "success" },
  dismissed: { key: "m81.decision.dismissed", tone: "neutral" },
} as const satisfies Readonly<Record<EsgReportDraftSuggestion["decision"], object>>;

/** Carbon reports. Without an edit right the server sends approved ones only (D247). */
export function ReportsTab({ showDrafts }: { readonly showDrafts: boolean }) {
  const t = useText();
  const query = useEsgCarbonReports();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m81.tab.reports")}</h2>
      <MakeReport />
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m81.report.empty")} />
      ) : (
        <>
          <ul aria-label={t("m81.tab.reports")} className="space-y-3">
            {rows.map((row) => (
              <ReportCard key={row.id} report={row} showDrafts={showDrafts} />
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}

function ReportCard({
  report,
  showDrafts,
}: {
  readonly report: EsgCarbonReport;
  readonly showDrafts: boolean;
}) {
  const t = useText();
  const { date, time, number } = useFormats();
  const institutionName = useInstitutionName();
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">
          {t("m81.period", { from: date(report.periodStart), to: date(report.periodEnd) })}
        </h3>
        <Badge tone={STATUS[report.status].tone}>{t(STATUS[report.status].key)}</Badge>
      </div>
      <p>{institutionName(report.institutionId)}</p>
      {report.status !== "approved" && <p>{t("m81.report.doNotQuote")}</p>}
      <p className="font-semibold">
        {t("m81.report.total", { value: number(report.totalKgCo2e) })}
      </p>
      <ul className="list-disc ps-5">
        {report.lines.map((line) => (
          <li key={line.activity}>
            {t("m81.report.line", {
              activity: t(ACTIVITY_KEY[line.activity]),
              quantity: t(UNIT_KEY[line.unit], { value: number(line.quantity) }),
              value: number(line.kgCo2e),
            })}
          </li>
        ))}
      </ul>
      {report.narrative !== null && (
        <p dir="auto" className="whitespace-pre-line">
          {report.narrative}
        </p>
      )}
      {report.approvedAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m81.report.approved", { time: time(report.approvedAt) })}
        </p>
      )}
      <ReportActions report={report} />
      {showDrafts && <Drafts report={report} />}
    </li>
  );
}

/** Texts the AI wrote from the totals; taking one over never approves the report (D216 rule 2). */
function Drafts({ report }: { readonly report: EsgCarbonReport }) {
  const t = useText();
  const query = useEsgReportDrafts();
  if (!query.data) return <TimeQueryState query={query} />;
  const rows = query.data.items.filter((row) => row.reportId === report.id);
  if (rows.length === 0) return null;
  return (
    <div className="space-y-2 border-t border-border-default pt-2">
      <h4 className="font-semibold">{t("m81.draft.title")}</h4>
      <p className="text-body-sm text-text-secondary">{t("m81.draft.intro")}</p>
      {rows.map((row) => (
        <div key={row.id} className="space-y-1">
          <Badge tone={DECISION[row.decision].tone}>{t(DECISION[row.decision].key)}</Badge>
          <div lang={row.locale} dir={getDirection(row.locale)} className="space-y-1">
            <p className="whitespace-pre-line">{row.proposedNarrative}</p>
            <ul className="list-disc ps-5">
              {row.highlights.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </div>
          <h5 className="font-semibold">{t("m81.draft.why")}</h5>
          <ul lang={row.locale} dir={getDirection(row.locale)} className="list-disc ps-5">
            {row.reasons.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <DecideText row={row} report={report} />
        </div>
      ))}
    </div>
  );
}
