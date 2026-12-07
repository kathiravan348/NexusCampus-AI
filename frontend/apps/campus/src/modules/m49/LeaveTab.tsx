import type { LeaveBalance } from "@nexus/contracts";
import {
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  useLeaveBalances,
  useLeaveTypes,
  useStaffLeaveRequest,
  useStaffLeaveRequests,
} from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { dayIn } from "../m41/SessionSchedule";
import { LeaveApplyDialog } from "./LeaveApplyDialog";
import { LeaveRequestActions } from "./LeaveRequestActions";
import { scopeToStaff, TimeQueryState, useM49StaffName } from "./StaffPicker";

const LEAVE_STATUS_TONE = {
  pending: "warning",
  approved: "success",
  rejected: "danger",
  cancelled: "neutral",
} as const;

/** Available leave balance: granted + carried − taken − pending. */
export function leaveDaysLeft(
  balance: Pick<LeaveBalance, "granted" | "carriedForward" | "taken" | "pending">,
): number {
  return balance.granted + balance.carriedForward - balance.taken - balance.pending;
}

function LeaveRequestDetail({
  requestId,
  ownStaffProfileId,
  onNotice,
}: {
  readonly requestId: string;
  readonly ownStaffProfileId: string | null;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const detail = useStaffLeaveRequest(requestId);

  if (!detail.data || readFailed(detail)) return <TimeQueryState query={detail} />;

  const row = detail.data;
  return (
    <div className="mt-3 space-y-1.5 border-t border-border-default pt-3">
      <h4 className="text-body-sm font-semibold text-text-primary">{t("m49.detail.title")}</h4>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-body-sm text-text-secondary">
          {t("m49.detail.duration", { span: t(`m49.halfDay.${camel(row.halfDay)}`) })}
        </p>
        {row.coverNeeded && <Badge tone="info">{t("m49.detail.coverNeeded")}</Badge>}
      </div>
      {row.reason !== null && (
        <p className="break-words text-body-sm text-text-primary">
          {t("m49.detail.reason", { reason: row.reason })}
        </p>
      )}
      {row.decisionNote !== null && (
        <p className="break-words text-body-sm text-text-primary">
          {t("m49.detail.decisionNote", { note: row.decisionNote })}
        </p>
      )}
      {row.document !== null && (
        <p className="break-words text-body-sm text-text-secondary">
          {t("m49.detail.document", { fileName: row.document.fileName })}
        </p>
      )}
      <LeaveRequestActions
        requestId={row.id}
        requestStaffProfileId={row.staffProfileId}
        status={row.status}
        ownStaffProfileId={ownStaffProfileId}
        onNotice={onNotice}
      />
    </div>
  );
}

export interface LeaveTabProps {
  readonly staffProfileId: string | null;
  readonly ownStaffProfileId: string | null;
}

/** Leave balances for the current year, leave requests, apply modal and detail actions (L1). */
export function LeaveTab({ staffProfileId, ownStaffProfileId }: LeaveTabProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const dateTime = (instant: string) => formatDateTime(instant, { locale: safe, timeZone });
  const staffName = useM49StaffName();

  const leaveTypes = useLeaveTypes();
  const balances = useLeaveBalances(staffProfileId);
  const requests = useStaffLeaveRequests(staffProfileId);
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const leaveTypeName = (leaveTypeId: string) =>
    leaveTypes.data?.items.find((row) => row.id === leaveTypeId)?.name ??
    t("m49.leave.unknownType");

  const scopedBalances = balances.data
    ? scopeToStaff(balances.data.items, staffProfileId, ownStaffProfileId)
    : [];
  const currentYear = Number(dayIn(timeZone, new Date()).slice(0, 4));
  const displayYear = scopedBalances.some((row) => row.year === currentYear)
    ? currentYear
    : scopedBalances.reduce((max, row) => Math.max(max, row.year), currentYear);
  const yearBalances = scopedBalances.filter((row) => row.year === displayYear);

  const sortedRequests = requests.data
    ? [...scopeToStaff(requests.data.items, staffProfileId, ownStaffProfileId)].sort(
        (a, b) => b.from.localeCompare(a.from) || b.createdAt.localeCompare(a.createdAt),
      )
    : [];
  const activeRequestId = sortedRequests.some((row) => row.id === selectedRequestId)
    ? selectedRequestId
    : null;

  const isOwn = staffProfileId === null || staffProfileId === ownStaffProfileId;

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
      <section className="space-y-3" aria-labelledby="m49-balances-title">
        <h2 id="m49-balances-title" className="text-section-title font-semibold text-text-primary">
          {t("m49.balances.title")}
        </h2>
        {!balances.data || readFailed(balances) ? (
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
        {!requests.data || readFailed(requests) ? (
          <TimeQueryState query={requests} />
        ) : sortedRequests.length === 0 ? (
          <EmptyState title={t("m49.requests.empty")} />
        ) : (
          <ul aria-label={t("m49.requests.label")} className="space-y-3">
            {sortedRequests.map((request) => {
              const isOpen = activeRequestId === request.id;
              const headingId = `m49-leave-req-${request.id}`;
              const dateRange =
                request.from === request.to
                  ? calendarDate(request.from)
                  : t("m49.requests.dateRange", {
                      from: calendarDate(request.from),
                      to: calendarDate(request.to),
                    });
              return (
                <li
                  key={request.id}
                  className="min-w-0 rounded-lg border border-border-default bg-bg-surface p-4"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 id={headingId} className="break-words font-semibold text-text-primary">
                          {leaveTypeName(request.leaveTypeId)}
                        </h3>
                        <Badge tone={LEAVE_STATUS_TONE[request.status]}>
                          {t(`m49.leaveStatus.${camel(request.status)}`)}
                        </Badge>
                      </div>
                      <p className="text-body-sm text-text-secondary">
                        {dateRange} ·{" "}
                        {t("m49.requests.days", {
                          count: request.days,
                          formatted: formatNumber(request.days, safe),
                        })}
                      </p>
                      {request.decidedByStaffProfileId && request.decidedAt && (
                        <p className="break-words text-body-sm text-text-secondary">
                          {t("m49.requests.decidedBy", {
                            name: staffName(request.decidedByStaffProfileId),
                            date: dateTime(request.decidedAt),
                          })}
                        </p>
                      )}
                    </div>
                    <Button
                      variant={isOpen ? "primary" : "secondary"}
                      className="min-h-11 shrink-0"
                      aria-expanded={isOpen}
                      aria-describedby={headingId}
                      onClick={() => setSelectedRequestId(isOpen ? null : request.id)}
                    >
                      {t(isOpen ? "m49.requests.hideDetails" : "m49.requests.viewDetails")}
                    </Button>
                  </div>
                  {isOpen && (
                    <LeaveRequestDetail
                      requestId={request.id}
                      ownStaffProfileId={ownStaffProfileId}
                      onNotice={setNotice}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
