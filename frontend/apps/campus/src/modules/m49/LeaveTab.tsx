import type { LeaveBalance } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useLeaveBalances, useLeaveTypes, useStaffLeaveRequests } from "@nexus/services";
import { EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { dayIn } from "../m41/SessionSchedule";
import { LeaveApplyDialog } from "./LeaveApplyDialog";
import { LeaveRequestCard } from "./LeaveRequestCard";
import { LeaveToDecide } from "./LeaveToDecide";
import { TimeQueryState } from "./StaffPicker";

/** Available leave balance: granted + carried − taken − pending. */
export function leaveDaysLeft(
  balance: Pick<LeaveBalance, "granted" | "carriedForward" | "taken" | "pending">,
): number {
  return balance.granted + balance.carriedForward - balance.taken - balance.pending;
}

export interface LeaveTabProps {
  readonly staffProfileId: string | null;
  readonly ownStaffProfileId: string | null;
  /** Shows the requests of all staff that wait for a decision. */
  readonly decides: boolean;
}

/** Leave balances for the current year, leave requests, apply modal and detail actions (L1). */
export function LeaveTab({ staffProfileId, ownStaffProfileId, decides }: LeaveTabProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  const leaveTypes = useLeaveTypes();
  const known = staffProfileId !== null;
  const paging = usePageState();
  const balances = useLeaveBalances(staffProfileId, known);
  const requests = useStaffLeaveRequests(staffProfileId, {
    page: paging.page,
    pageSize: paging.pageSize,
  });
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const leaveTypeName = (leaveTypeId: string) =>
    leaveTypes.data?.items.find((row) => row.id === leaveTypeId)?.name ??
    t("m49.leave.unknownType");

  const scopedBalances = balances.data?.items ?? [];
  const currentYear = Number(dayIn(timeZone, new Date()).slice(0, 4));
  const displayYear = scopedBalances.some((row) => row.year === currentYear)
    ? currentYear
    : scopedBalances.reduce((max, row) => Math.max(max, row.year), currentYear);
  const yearBalances = scopedBalances.filter((row) => row.year === displayYear);

  const isOwn = staffProfileId === ownStaffProfileId;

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
      {decides && <LeaveToDecide ownStaffProfileId={ownStaffProfileId} onNotice={setNotice} />}
      <section className="space-y-3" aria-labelledby="m49-balances-title">
        <h2 id="m49-balances-title" className="text-section-title font-semibold text-text-primary">
          {t("m49.balances.title")}
        </h2>
        {known && (!balances.data || readFailed(balances)) ? (
          <TimeQueryState query={balances} />
        ) : yearBalances.length === 0 ? (
          <EmptyState title={t("m49.balances.empty")} />
        ) : (
          <ul aria-label={t("m49.balances.label")} className="space-y-3">
            {yearBalances.map((balance) => {
              const left = leaveDaysLeft(balance);
              return (
                <li
                  key={`${balance.staffProfileId}-${balance.leaveTypeId}-${balance.year}`}
                  className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="break-words font-semibold text-text-primary">
                      {leaveTypeName(balance.leaveTypeId)}
                    </h3>
                    <span className="text-body-sm text-text-secondary">
                      {t("m49.balances.year", { year: String(balance.year) })}
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-3 text-body-sm sm:grid-cols-5">
                    <div>
                      <dt className="text-text-secondary">{t("m49.balances.granted")}</dt>
                      <dd className="font-medium text-text-primary">
                        {formatNumber(balance.granted, safe)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">{t("m49.balances.carried")}</dt>
                      <dd className="font-medium text-text-primary">
                        {formatNumber(balance.carriedForward, safe)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">{t("m49.balances.taken")}</dt>
                      <dd className="font-medium text-text-primary">
                        {formatNumber(balance.taken, safe)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">{t("m49.balances.pending")}</dt>
                      <dd className="font-medium text-text-primary">
                        {formatNumber(balance.pending, safe)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">{t("m49.balances.left")}</dt>
                      <dd className="font-semibold text-text-primary">
                        {formatNumber(left, safe)}
                      </dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="m49-requests-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="m49-requests-title"
            className="text-section-title font-semibold text-text-primary"
          >
            {t("m49.requests.title")}
          </h2>
          <LeaveApplyDialog
            leaveTypes={leaveTypes.data?.items ?? []}
            isOwn={isOwn}
            ownStaffProfileId={ownStaffProfileId}
            onNotice={setNotice}
          />
        </div>
        {known && (!requests.data || readFailed(requests)) ? (
          <TimeQueryState query={requests} />
        ) : !requests.data?.items.length ? (
          <EmptyState title={t("m49.requests.empty")} />
        ) : (
          <ul aria-label={t("m49.requests.label")} className="space-y-3">
            {requests.data.items.map((request) => {
              return (
                <LeaveRequestCard
                  key={request.id}
                  request={request}
                  isOpen={selectedRequestId === request.id}
                  onToggle={() =>
                    setSelectedRequestId(selectedRequestId === request.id ? null : request.id)
                  }
                  ownStaffProfileId={ownStaffProfileId}
                  onNotice={setNotice}
                />
              );
            })}
          </ul>
        )}
        <Pager state={paging} data={requests.data} loading={requests.isFetching} />
      </section>
    </div>
  );
}
