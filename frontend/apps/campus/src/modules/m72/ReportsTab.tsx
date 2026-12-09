import {
  AccreditationSelfStudyReportSchema,
  pageSchema,
  type AccreditationSelfStudyReport,
} from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { queryKeys } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useRef, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState, useM49StaffName } from "../m49/StaffPicker";
import { accessDenied } from "./actionError";
import {
  AccreditationPagination,
  useAccreditationPage,
  useCriterionCatalog,
  useFrameworkCatalog,
} from "./FrameworksTab";
import { SelfStudyActions } from "./SelfStudyActions";

const reportPage = pageSchema(AccreditationSelfStudyReportSchema);
type Access = { readonly online: boolean; readonly canManage: boolean };

export function ReportsTab({ canManage, online }: Access) {
  const t = useText();
  const frameworks = useFrameworkCatalog(canManage);
  const reports = useAccreditationPage(
    (scope) => queryKeys.m72.accreditationSelfStudyReports(scope, null),
    "/accreditation-self-study-reports",
    reportPage,
    canManage,
  );
  const [selected, setSelected] = useState<string | null>(null);
  const detailId = useId();
  if (accessDenied(frameworks.error)) return <TimeQueryState query={frameworks} />;
  const visible = reports.data?.items.filter(
    ({ status }) => canManage || status === "approved" || status === "submitted",
  );

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m72.tab.reports")}</h2>
      {!visible ? (
        <TimeQueryState query={reports} />
      ) : visible.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul className="space-y-2">
          {visible.map((report) => {
            const framework = frameworks.data?.find((row) => row.id === report.frameworkId);
            return (
              <ReportItem
                key={report.id}
                report={report}
                frameworkName={framework?.name}
                expanded={selected === report.id}
                detailId={detailId}
                toggle={() => setSelected(selected === report.id ? null : report.id)}
                canManage={canManage}
                online={online}
              />
            );
          })}
        </ul>
      )}
      <AccreditationPagination
        page={reports.page}
        total={reports.total}
        onPageChange={(page) => {
          setSelected(null);
          reports.setPage(page);
        }}
      />
    </section>
  );
}

function ReportItem({
  report,
  frameworkName,
  expanded,
  detailId,
  toggle,
  canManage,
  online,
}: Access & {
  readonly report: AccreditationSelfStudyReport;
  readonly frameworkName: string | undefined;
  readonly expanded: boolean;
  readonly detailId: string;
  readonly toggle: () => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const staffName = useM49StaffName();
  return (
    <li className="min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3">
      <h3 className="font-semibold">{report.cycleLabel}</h3>
      {frameworkName && <p>{t("m72.report.framework", { name: frameworkName })}</p>}
      <Badge>{t(`m72.reportStatus.${camel(report.status)}`)}</Badge>
      {report.approvedByStaffProfileId && report.approvedAt && (
        <p>
          {t("m72.report.approved", {
            name: staffName(report.approvedByStaffProfileId),
            date: formatDateTime(report.approvedAt, { locale: safeLocale, timeZone }),
          })}
        </p>
      )}
      {report.submittedAt && (
        <p>
          {t("m72.report.submitted", {
            date: formatDateTime(report.submittedAt, { locale: safeLocale, timeZone }),
          })}
        </p>
      )}
      <Button
        variant="secondary"
        className="min-h-11"
        aria-expanded={expanded}
        aria-controls={expanded ? detailId : undefined}
        onClick={toggle}
      >
        {t(expanded ? "m72.report.hideSections" : "m72.report.viewSections")}
      </Button>
      {expanded && (
        <div id={detailId}>
          <ReportSections report={report} canManage={canManage} online={online} />
        </div>
      )}
    </li>
  );
}

function ReportSections({
  report,
  canManage,
  online,
}: Access & { readonly report: AccreditationSelfStudyReport }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const staffName = useM49StaffName();
  const heading = useRef<HTMLHeadingElement>(null);
  const criteria = useCriterionCatalog(report.frameworkId, canManage);
  if (accessDenied(criteria.error)) return <TimeQueryState query={criteria} />;
  const byId = new Map(criteria.data?.map((criterion) => [criterion.id, criterion]));
  const used = new Set(report.sections.map((section) => section.criterionId));

  return (
    <section className="space-y-2">
      <h4 ref={heading} tabIndex={-1} className="font-semibold">
        {t("m72.report.sections")}
      </h4>
      {!criteria.data && <TimeQueryState query={criteria} />}
      <ul className="space-y-2" aria-label={t("m72.report.sections")}>
        {report.sections.map((section) => {
          const criterion = byId.get(section.criterionId);
          return (
            <li key={section.criterionId} className="space-y-2 border-s border-border-default ps-2">
              <h5 className="font-semibold">
                {criterion
                  ? t("m72.framework.criterionLabel", {
                      code: criterion.code,
                      title: criterion.title,
                    })
                  : t("m72.report.section")}
              </h5>
              {section.aiDrafted && <Badge>{t("m72.report.aiDraft")}</Badge>}
              <p className="whitespace-pre-wrap break-words">{section.body}</p>
              <p>
                {section.reviewedByStaffProfileId && section.reviewedAt
                  ? t("m72.review.by", {
                      name: staffName(section.reviewedByStaffProfileId),
                      date: formatDateTime(section.reviewedAt, { locale: safeLocale, timeZone }),
                    })
                  : t("m72.review.none")}
              </p>
              {canManage && (
                <SelfStudyActions
                  report={report}
                  section={section}
                  online={online}
                  focusTarget={heading}
                />
              )}
            </li>
          );
        })}
      </ul>
      {canManage && (
        <SelfStudyActions
          report={report}
          available={
            report.sections.length < 100
              ? (criteria.data ?? []).filter(({ id }) => !used.has(id))
              : []
          }
          online={online}
          focusTarget={heading}
        />
      )}
    </section>
  );
}
