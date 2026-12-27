import {
  LogbookSummaryDecisionSchema,
  type LogbookSummary,
  type LogbookSummaryDecision,
} from "@nexus/contracts";
import {
  formatDate,
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useInternships, useLogbookSummaries, useInternshipsByIds } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { useM68Permission } from "./actionError";
import { card, internshipLabel } from "./InternshipsTab";
import { SummaryDecisionDialog } from "./SummaryDecisionDialog";

const DECISION_TONE: Readonly<
  Record<LogbookSummaryDecision, "neutral" | "success" | "info" | "danger">
> = {
  pending: "neutral",
  accepted: "success",
  edited: "info",
  rejected: "danger",
};

/**
 * AI logbook summaries (M68, `m68.internship.read`; D192 rule 7, A-3…A-5, V-7).
 * Renders rows strictly as the server scopes them (learners receive an empty list and see
 * "No summaries to show"). Every row carries "AI suggestion — a person decides" and no
 * accept / reject control.
 */
export function SummariesTab() {
  const t = useText();
  const online = useOnline();
  const canApprove = useM68Permission("m68.logbook.approve");
  const [internshipId, setInternshipId] = useState("");
  const [decision, setDecision] = useState<LogbookSummaryDecision | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const internships = useInternships();
  const summariesFilter = {
    ...(internshipId === "" ? {} : { internshipId }),
    ...(decision === "" ? {} : { decision }),
  };
  const paging = usePageState(JSON.stringify(summariesFilter));
  const summaries = useLogbookSummaries({ ...summariesFilter, ...pageOf(paging) });
  const staffName = useStaffName();

  const shownInternships = useInternshipsByIds(
    (summaries.data?.items ?? []).map((row) => row.internshipId),
  );
  const labelOf = (id: string) => {
    const row = shownInternships.get(id);
    return row ? internshipLabel(row) : t("m68.common.unknownInternship");
  };
  const internshipOptions = [
    { value: "", label: t("m68.filter.allInternships") },
    ...(internships.data?.items ?? []).map((row) => ({
      value: row.id,
      label: internshipLabel(row),
    })),
  ];

  const decisionOptions = [
    { value: "", label: t("m68.filter.allDecisions") },
    ...LogbookSummaryDecisionSchema.options.map((value) => ({
      value,
      label: t(`m68.summary.decision.${camel(value)}`),
    })),
  ];

  const rows = summaries.data?.items ?? null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-section-title font-semibold">{t("m68.tab.summaries")}</h2>
        {canApprove && !online && (
          <p className="text-body-sm text-text-secondary">{t("m68.action.offline")}</p>
        )}
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m68.filter.internship")}
            options={internshipOptions}
            value={internshipId}
            onChange={(event) => setInternshipId(event.target.value)}
          />
        </div>
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m68.filter.decision")}
            options={decisionOptions}
            value={decision}
            onChange={(event) => setDecision(event.target.value as LogbookSummaryDecision | "")}
          />
        </div>
      </div>
      {!rows ? (
        <TimeQueryState query={summaries} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m68.summary.empty")} />
      ) : (
        <ul aria-label={t("m68.tab.summaries")} className="space-y-3">
          {rows.map((summary) => (
            <LogbookSummaryCard
              key={summary.id}
              summary={summary}
              internshipText={labelOf(summary.internshipId)}
              deciderName={
                summary.decidedByStaffProfileId !== null
                  ? staffName(summary.decidedByStaffProfileId)
                  : null
              }
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
      <Pager state={paging} data={summaries.data} loading={summaries.isPlaceholderData} />
    </section>
  );
}

function LogbookSummaryCard({
  summary,
  internshipText,
  deciderName,
  onNotice,
}: {
  readonly summary: LogbookSummary;
  readonly internshipText: string;
  readonly deciderName: string | null;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">{t("m68.summary.aiLabel")}</Badge>
          <span className="font-semibold text-text-primary">{internshipText}</span>
          <Badge tone={DECISION_TONE[summary.decision]}>
            {t(`m68.summary.decision.${camel(summary.decision)}`)}
          </Badge>
        </div>
        <span className="text-body-sm text-text-secondary">
          {t("m68.summary.weeksCovered", {
            from: formatDate(summary.fromWeek, { locale: safeLocale, timeZone }),
            to: formatDate(summary.toWeek, { locale: safeLocale, timeZone }),
          })}
        </span>
      </div>
      <p className="text-body-sm text-text-primary">{summary.summary}</p>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">
          {t("m68.summary.reasonsLabel")}
        </p>
        <ul className="list-disc space-y-1 ps-5 text-body-sm text-text-secondary">
          {summary.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-body-sm text-text-secondary">
          {deciderName !== null && summary.decidedAt !== null
            ? t("m68.summary.decidedBy", {
                name: deciderName,
                time: formatDateTime(summary.decidedAt, { locale: safeLocale, timeZone }),
              })
            : t("m68.summary.notDecided")}
        </p>
        <SummaryDecisionDialog summary={summary} onNotice={onNotice} />
      </div>
    </li>
  );
}
