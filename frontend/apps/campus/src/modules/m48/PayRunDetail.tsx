import {
  formatDateTime,
  formatMoney,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  usePayRun,
  usePayrollAnomalyFlags,
  usePayslips,
  useStaffEmployments,
} from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { AnomalyFlagDecision } from "./AnomalyFlagDecision";
import {
  PAY_RUN_STATUS_TONE,
  PayrollQueryState,
  PayslipDetail,
  useM48StaffName,
} from "./MyPayslips";
import { PayRunActions } from "./PayRunActions";

const FLAG_SEVERITY_TONE = {
  info: "info",
  warning: "warning",
  critical: "danger",
} as const;

const FLAG_RESOLUTION_TONE = {
  open: "warning",
  confirmed_issue: "danger",
  dismissed: "neutral",
} as const;

const EMPTY_PROFILES = new Map<string, string>();

function RunPayslipRows({
  payRunId,
  profileByEmploymentId,
}: {
  readonly payRunId: string;
  readonly profileByEmploymentId: ReadonlyMap<string, string>;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const staffName = useM48StaffName();
  const paging = usePageState();
  const { page, pageSize } = paging;
  const payslips = usePayslips(payRunId, null, { page, pageSize });
  const [selectedPayslipId, setSelectedPayslipId] = useState<string | null>(null);

  if (!payslips.data || readFailed(payslips)) return <PayrollQueryState query={payslips} />;

  const items = payslips.data.items;
  const activeId = items.some((slip) => slip.id === selectedPayslipId) ? selectedPayslipId : null;

  if (items.length === 0) return <EmptyState title={t("m48.payslips.empty")} />;

  return (
    <div className="space-y-3">
      <ul aria-label={t("m48.runDetail.payslipsLabel")} className="space-y-3">
        {items.map((slip, row) => {
          const index = (page - 1) * pageSize + row;
          const staffProfileId = profileByEmploymentId.get(slip.staffEmploymentId);
          const displayName = staffProfileId
            ? staffName(staffProfileId, index)
            : t("m48.staff.numbered", { number: index + 1 });
          const isOpen = activeId === slip.id;
          const headingId = `m48-run-slip-${slip.id}`;
          return (
            <li
              key={slip.id}
              className="min-w-0 rounded-lg border border-border-default bg-bg-surface p-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <h3 id={headingId} className="break-words font-semibold text-text-primary">
                    {displayName}
                  </h3>
                  <p className="text-body-sm font-medium tabular-nums text-text-primary">
                    {t("m48.payslips.net", { amount: formatMoney(slip.net, slip.currency, safe) })}
                  </p>
                </div>
                <Button
                  variant={isOpen ? "primary" : "secondary"}
                  className="min-h-11 shrink-0"
                  aria-expanded={isOpen}
                  aria-describedby={headingId}
                  onClick={() => setSelectedPayslipId(isOpen ? null : slip.id)}
                >
                  {t(isOpen ? "m48.payslips.hideDetails" : "m48.payslips.viewDetails")}
                </Button>
              </div>
              {isOpen && <PayslipDetail payslipId={slip.id} />}
            </li>
          );
        })}
      </ul>
      <Pager state={paging} data={payslips.data} loading={payslips.isFetching} />
    </div>
  );
}

function RunPayslipsWithEmployments({ payRunId }: { readonly payRunId: string }) {
  const employments = useStaffEmployments();
  const profileByEmploymentId = new Map(
    (employments.data?.items ?? []).map((emp) => [emp.id, emp.staffProfileId]),
  );
  return <RunPayslipRows payRunId={payRunId} profileByEmploymentId={profileByEmploymentId} />;
}

export interface PayRunDetailProps {
  readonly payRunId: string;
  readonly canReadStaff: boolean;
}

/** One pay run's summary, payslips (net only until expanded) and AI anomaly flags. */
export function PayRunDetail({ payRunId, canReadStaff }: PayRunDetailProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const dateTime = (instant: string) => formatDateTime(instant, { locale: safe, timeZone });
  const staffName = useM48StaffName();

  const runQuery = usePayRun(payRunId);
  const flags = usePayrollAnomalyFlags(payRunId);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  if (!runQuery.data || readFailed(runQuery)) return <PayrollQueryState query={runQuery} />;

  const run = runQuery.data;
  const money = (minor: number) => formatMoney(minor, run.currency, safe);

  return (
    <div className="min-w-0 space-y-6">
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p
            role="status"
            className="rounded-md border border-border-default bg-bg-surface px-4 py-3 text-body-sm text-text-primary"
          >
            {t(notice)}
          </p>
        )}
      </div>
      <section
        aria-labelledby="m48-run-summary-title"
        className="min-w-0 space-y-3 rounded-lg border border-border-default bg-bg-surface p-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2
            id="m48-run-summary-title"
            className="text-section-title font-semibold text-text-primary"
          >
            {t("m48.period.range", {
              start: calendarDate(run.periodStart),
              end: calendarDate(run.periodEnd),
            })}
          </h2>
          <Badge tone={PAY_RUN_STATUS_TONE[run.status]}>
            {t(`m48.runStatus.${camel(run.status)}`)}
          </Badge>
        </div>
        <p className="text-body-sm text-text-secondary">
          {t("m48.runs.payDate", { date: calendarDate(run.payDate) })} ·{" "}
          {t("m48.runs.staffCount", {
            count: run.staffCount,
            formatted: formatNumber(run.staffCount, safe),
          })}
        </p>
        <dl className="grid grid-cols-1 gap-3 text-body-sm sm:grid-cols-3">
          <div>
            <dt className="text-text-secondary">{t("m48.runs.gross")}</dt>
            <dd className="font-medium tabular-nums text-text-primary">{money(run.grossTotal)}</dd>
          </div>
          <div>
            <dt className="text-text-secondary">{t("m48.runs.deductions")}</dt>
            <dd className="font-medium tabular-nums text-text-primary">
              {money(run.deductionTotal)}
            </dd>
          </div>
          <div>
            <dt className="text-text-secondary">{t("m48.runs.net")}</dt>
            <dd className="font-semibold tabular-nums text-text-primary">{money(run.netTotal)}</dd>
          </div>
        </dl>
        {run.approvedByStaffProfileId && run.approvedAt && (
          <p className="break-words text-body-sm text-text-secondary">
            {t("m48.runs.approvedBy", {
              name: staffName(run.approvedByStaffProfileId),
              date: dateTime(run.approvedAt),
            })}
          </p>
        )}
        <PayRunActions payRunId={run.id} status={run.status} onNotice={setNotice} />
      </section>

      <section className="space-y-3" aria-labelledby="m48-run-payslips-title">
        <h2
          id="m48-run-payslips-title"
          className="text-section-title font-semibold text-text-primary"
        >
          {t("m48.runDetail.payslipsTitle")}
        </h2>
        {canReadStaff ? (
          <RunPayslipsWithEmployments payRunId={payRunId} />
        ) : (
          <RunPayslipRows payRunId={payRunId} profileByEmploymentId={EMPTY_PROFILES} />
        )}
      </section>

      <section className="space-y-3" aria-labelledby="m48-run-flags-title">
        <h2 id="m48-run-flags-title" className="text-section-title font-semibold text-text-primary">
          {t("m48.flags.title")}
        </h2>
        {!flags.data || readFailed(flags) ? (
          <PayrollQueryState query={flags} />
        ) : flags.data.items.length === 0 ? (
          <EmptyState title={t("m48.flags.empty")} />
        ) : (
          <ul aria-label={t("m48.flags.label")} className="space-y-3">
            {flags.data.items.map((flag) => (
              <li
                key={flag.id}
                className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <p className="text-body-sm font-medium text-text-secondary">
                  {t("m48.flags.aiLabel")}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="break-words font-semibold text-text-primary">
                    {t(`m48.flagKind.${camel(flag.kind)}`)}
                  </h3>
                  <Badge tone={FLAG_SEVERITY_TONE[flag.severity]}>
                    {t(`m48.flagSeverity.${camel(flag.severity)}`)}
                  </Badge>
                  <Badge tone={FLAG_RESOLUTION_TONE[flag.resolution]}>
                    {t(`m48.flagResolution.${camel(flag.resolution)}`)}
                  </Badge>
                </div>
                <div className="space-y-1">
                  <h4 className="text-body-sm font-medium text-text-secondary">
                    {t("m48.flags.reasons")}
                  </h4>
                  <ul className="list-disc space-y-1 ps-5 text-body-sm text-text-primary">
                    {flag.reasons.map((reason, index) => (
                      <li key={`${flag.id}-${reason.field}-${index}`} className="break-words">
                        {t("m48.flags.reasonItem", {
                          field: reason.field,
                          detail: reason.detail,
                        })}
                      </li>
                    ))}
                  </ul>
                </div>
                {flag.resolvedByStaffProfileId && flag.resolvedAt && (
                  <p className="break-words text-body-sm text-text-secondary">
                    {t("m48.flags.resolvedBy", {
                      name: staffName(flag.resolvedByStaffProfileId),
                      date: dateTime(flag.resolvedAt),
                    })}
                  </p>
                )}
                {flag.resolutionNote !== null && (
                  <p className="break-words text-body-sm text-text-primary">
                    {t("m48.flags.resolutionNote", { note: flag.resolutionNote })}
                  </p>
                )}
                <AnomalyFlagDecision
                  flagId={flag.id}
                  resolution={flag.resolution}
                  onNotice={setNotice}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
