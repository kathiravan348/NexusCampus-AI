import type { PayRun, Payslip } from "@nexus/contracts";
import {
  formatDate,
  formatMoney,
  formatNumber,
  isKnownMessageKey,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type Translate,
} from "@nexus/i18n";
import { useMe, usePayRuns, usePayslip, usePayslips } from "@nexus/services";
import { Button, EmptyState } from "@nexus/ui-core";
import { WifiOff } from "lucide-react";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";

export const PAY_RUN_STATUS_TONE = {
  draft: "neutral",
  calculated: "info",
  approved: "info",
  paid: "success",
  cancelled: "warning",
} as const;

export interface PayrollQueryStateProps {
  readonly query: {
    readonly data: unknown;
    readonly isError: boolean;
    readonly error: unknown;
    readonly refetch: () => unknown;
  };
}

/** Shared loading, error and offline state for M48 online-only reads (L0). */
export function PayrollQueryState({ query }: PayrollQueryStateProps) {
  const t = useText();
  const online = useOnline();
  if (!online) {
    return <EmptyState icon={<WifiOff className="h-6 w-6" />} title={t("m48.offline.title")} />;
  }
  if (readFailed(query)) return <LoadState retry={query.refetch} />;
  return <LoadState />;
}

/** Staff display name via `useStaffName`, with a numbered fallback when another name is unavailable. */
export function useM48StaffName() {
  const t = useText();
  const me = useMe();
  const staffName = useStaffName();
  const fallback = t("m41.sessions.staff");
  return (staffProfileId: string, index?: number) => {
    const resolved = staffName(staffProfileId);
    if (resolved !== fallback) return resolved;
    if (
      me.data?.roleProfiles.some(
        (profile) => profile.id === staffProfileId && profile.personId === me.data.person.id,
      )
    ) {
      return me.data.person.legalName;
    }
    return index !== undefined
      ? t("m48.staff.numbered", { number: index + 1 })
      : t("m48.staff.unknown");
  };
}

function componentLabel(code: string, t: Translate): string {
  const key = `m48.component.${camel(code.toLowerCase())}`;
  return isKnownMessageKey(key) ? t(key) : code;
}

/** Expandable payslip detail: earnings, deductions, totals, days and masked bank account last 4. */
export function PayslipDetail({ payslipId }: { readonly payslipId: string }) {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const detail = usePayslip(payslipId);

  if (!detail.data || readFailed(detail)) return <PayrollQueryState query={detail} />;

  const slip = detail.data;
  const money = (minor: number) => formatMoney(minor, slip.currency, safe);
  const earnings = slip.lines.filter((line) => line.kind === "earning");
  const deductions = slip.lines.filter((line) => line.kind === "deduction");

  return (
    <div className="mt-3 space-y-4 border-t border-border-default pt-3">
      <h4 className="text-body-sm font-semibold text-text-primary">
        {t("m48.payslip.detailTitle")}
      </h4>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <h5 className="text-body-sm font-semibold text-text-secondary">
            {t("m48.payslip.earnings")}
          </h5>
          <ul className="space-y-1 text-body-sm">
            {earnings.map((line) => (
              <li
                key={`earning-${line.componentCode}`}
                className="flex items-center justify-between gap-3"
              >
                <span className="break-words text-text-primary">
                  {componentLabel(line.componentCode, t)}
                </span>
                <span className="shrink-0 font-medium tabular-nums text-text-primary">
                  {money(line.amount)}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-1.5">
          <h5 className="text-body-sm font-semibold text-text-secondary">
            {t("m48.payslip.deductions")}
          </h5>
          {deductions.length === 0 ? (
            <p className="text-body-sm text-text-secondary">{t("m48.payslip.noDeductions")}</p>
          ) : (
            <ul className="space-y-1 text-body-sm">
              {deductions.map((line) => (
                <li
                  key={`deduction-${line.componentCode}`}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="break-words text-text-primary">
                    {componentLabel(line.componentCode, t)}
                  </span>
                  <span className="shrink-0 font-medium tabular-nums text-text-primary">
                    {money(line.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-body-sm sm:grid-cols-3">
        <div>
          <dt className="text-text-secondary">{t("m48.payslip.gross")}</dt>
          <dd className="font-medium tabular-nums text-text-primary">{money(slip.gross)}</dd>
        </div>
        <div>
          <dt className="text-text-secondary">{t("m48.payslip.deductionsTotal")}</dt>
          <dd className="font-medium tabular-nums text-text-primary">{money(slip.deductions)}</dd>
        </div>
        <div>
          <dt className="text-text-secondary">{t("m48.payslip.net")}</dt>
          <dd className="font-semibold tabular-nums text-text-primary">{money(slip.net)}</dd>
        </div>
        <div>
          <dt className="text-text-secondary">{t("m48.payslip.paidDays")}</dt>
          <dd className="font-medium tabular-nums text-text-primary">
            {formatNumber(slip.paidDays, safe)}
          </dd>
        </div>
        <div>
          <dt className="text-text-secondary">{t("m48.payslip.lossOfPayDays")}</dt>
          <dd className="font-medium tabular-nums text-text-primary">
            {formatNumber(slip.lossOfPayDays, safe)}
          </dd>
        </div>
        <div>
          <dt className="text-text-secondary">{t("m48.payslip.bankAccount")}</dt>
          <dd className="font-medium tabular-nums text-text-primary">
            {slip.bankAccountLast4 !== null
              ? t("m48.payslip.bankMasked", { last4: slip.bankAccountLast4 })
              : t("m48.common.none")}
          </dd>
        </div>
      </dl>
    </div>
  );
}

const EMPTY_RUNS = new Map<string, PayRun>();

function payDateSortKey(slip: Payslip, runsById: ReadonlyMap<string, PayRun>): string {
  return (
    runsById.get(slip.payRunId)?.payDate ??
    slip.publishedAt?.slice(0, 10) ??
    slip.createdAt.slice(0, 10)
  );
}

function MyPayslipsRows({
  ownStaffProfileId,
  runsById,
}: {
  readonly ownStaffProfileId: string;
  readonly runsById: ReadonlyMap<string, PayRun>;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const payslips = usePayslips(null, ownStaffProfileId);
  const [selectedPayslipId, setSelectedPayslipId] = useState<string | null>(null);

  if (!payslips.data || readFailed(payslips)) return <PayrollQueryState query={payslips} />;

  const published = [...payslips.data.items]
    .filter((slip) => slip.publishedAt !== null)
    .sort(
      (a, b) =>
        payDateSortKey(b, runsById).localeCompare(payDateSortKey(a, runsById)) ||
        (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""),
    );
  const activeId = published.some((slip) => slip.id === selectedPayslipId)
    ? selectedPayslipId
    : null;

  return (
    <section className="space-y-3" aria-labelledby="m48-my-payslips-title">
      <h2 id="m48-my-payslips-title" className="text-section-title font-semibold text-text-primary">
        {t("m48.payslips.title")}
      </h2>
      {published.length === 0 ? (
        <EmptyState title={t("m48.payslips.empty")} />
      ) : (
        <ul aria-label={t("m48.payslips.label")} className="space-y-3">
          {published.map((slip) => {
            const run = runsById.get(slip.payRunId);
            const isOpen = activeId === slip.id;
            const headingId = `m48-my-slip-${slip.id}`;
            const publishedDate = formatDate(slip.publishedAt!, { locale: safe, timeZone });
            const heading = run
              ? t("m48.period.range", {
                  start: calendarDate(run.periodStart),
                  end: calendarDate(run.periodEnd),
                })
              : t("m48.payslips.publishedHeading", { date: publishedDate });
            return (
              <li
                key={slip.id}
                className="min-w-0 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <h3 id={headingId} className="break-words font-semibold text-text-primary">
                      {heading}
                    </h3>
                    <p className="text-body-sm text-text-secondary">
                      {run
                        ? t("m48.payslips.payDate", { date: calendarDate(run.payDate) })
                        : t("m48.payslips.publishedDate", { date: publishedDate })}
                    </p>
                    <p className="text-body-sm font-medium tabular-nums text-text-primary">
                      {t("m48.payslips.net", {
                        amount: formatMoney(slip.net, slip.currency, safe),
                      })}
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
      )}
    </section>
  );
}

function MyPayslipsWithRuns({ ownStaffProfileId }: { readonly ownStaffProfileId: string }) {
  const runs = usePayRuns();
  const runsById = new Map((runs.data?.items ?? []).map((run) => [run.id, run]));
  return <MyPayslipsRows ownStaffProfileId={ownStaffProfileId} runsById={runsById} />;
}

export interface MyPayslipsProps {
  readonly ownStaffProfileId: string | null;
  readonly canReadPayroll: boolean;
}

/** The viewer's own published payslips, newest pay date first (online only). */
export function MyPayslips({ ownStaffProfileId, canReadPayroll }: MyPayslipsProps) {
  const t = useText();
  if (ownStaffProfileId === null) return <EmptyState title={t("m48.payslips.empty")} />;
  return canReadPayroll ? (
    <MyPayslipsWithRuns ownStaffProfileId={ownStaffProfileId} />
  ) : (
    <MyPayslipsRows ownStaffProfileId={ownStaffProfileId} runsById={EMPTY_RUNS} />
  );
}
