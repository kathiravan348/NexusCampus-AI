import {
  formatDateTime,
  formatMoney,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
} from "@nexus/i18n";
import { usePayRuns } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { PAY_RUN_STATUS_TONE, PayrollQueryState, useM48StaffName } from "./MyPayslips";
import { PayRunDetail } from "./PayRunDetail";

export interface PayRunsTabProps {
  readonly canReadStaff: boolean;
}

/** Pay runs newest first; selecting a run opens its payslips and AI flags in component state. */
export function PayRunsTab({ canReadStaff }: PayRunsTabProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const dateTime = (instant: string) => formatDateTime(instant, { locale: safe, timeZone });
  const staffName = useM48StaffName();

  const runs = usePayRuns();
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

  if (selectedRunId !== null) {
    return (
      <div className="min-w-0 space-y-4">
        <Button variant="secondary" className="min-h-11" onClick={() => setSelectedRunId(null)}>
          {t("m48.runs.back")}
        </Button>
        <PayRunDetail payRunId={selectedRunId} canReadStaff={canReadStaff} />
      </div>
    );
  }

  if (!runs.data || readFailed(runs)) return <PayrollQueryState query={runs} />;

  const sorted = [...runs.data.items].sort(
    (a, b) =>
      b.payDate.localeCompare(a.payDate) ||
      b.periodStart.localeCompare(a.periodStart) ||
      b.createdAt.localeCompare(a.createdAt),
  );

  return (
    <section className="space-y-3" aria-labelledby="m48-pay-runs-title">
      <h2 id="m48-pay-runs-title" className="text-section-title font-semibold text-text-primary">
        {t("m48.runs.title")}
      </h2>
      {sorted.length === 0 ? (
        <EmptyState title={t("m48.runs.empty")} />
      ) : (
        <ul aria-label={t("m48.runs.label")} className="space-y-3">
          {sorted.map((run) => {
            const headingId = `m48-run-${run.id}`;
            const money = (minor: number) => formatMoney(minor, run.currency, safe);
            return (
              <li
                key={run.id}
                className="min-w-0 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 id={headingId} className="break-words font-semibold text-text-primary">
                        {t("m48.period.range", {
                          start: calendarDate(run.periodStart),
                          end: calendarDate(run.periodEnd),
                        })}
                      </h3>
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
                        <dd className="font-medium tabular-nums text-text-primary">
                          {money(run.grossTotal)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-text-secondary">{t("m48.runs.deductions")}</dt>
                        <dd className="font-medium tabular-nums text-text-primary">
                          {money(run.deductionTotal)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-text-secondary">{t("m48.runs.net")}</dt>
                        <dd className="font-semibold tabular-nums text-text-primary">
                          {money(run.netTotal)}
                        </dd>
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
                  </div>
                  <Button
                    variant="secondary"
                    className="min-h-11 shrink-0"
                    aria-describedby={headingId}
                    onClick={() => setSelectedRunId(run.id)}
                  >
                    {t("m48.runs.open")}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
