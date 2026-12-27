import type { StaffLeaveRequest } from "@nexus/contracts";
import {
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useLeaveTypes, useStaffLeaveRequest } from "@nexus/services";
import { Badge, Button } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { LeaveRequestActions } from "./LeaveRequestActions";
import { TimeQueryState, useM49StaffName } from "./StaffPicker";

const LEAVE_STATUS_TONE = {
  pending: "warning",
  approved: "success",
  rejected: "danger",
  cancelled: "neutral",
} as const;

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

export interface LeaveRequestCardProps {
  readonly request: StaffLeaveRequest;
  /** The name on top, in a list with requests of more than one person. */
  readonly person?: string;
  readonly isOpen: boolean;
  readonly onToggle: () => void;
  readonly ownStaffProfileId: string | null;
  readonly onNotice: (key: MessageKey) => void;
}

/** One leave request; opening it reads the reason and shows what the viewer may do. */
export function LeaveRequestCard({
  request,
  person,
  isOpen,
  onToggle,
  ownStaffProfileId,
  onNotice,
}: LeaveRequestCardProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const dateTime = (instant: string) => formatDateTime(instant, { locale: safe, timeZone });
  const staffName = useM49StaffName();
  const leaveTypes = useLeaveTypes();
  const leaveType =
    leaveTypes.data?.items.find((row) => row.id === request.leaveTypeId)?.name ??
    t("m49.leave.unknownType");
  const headingId = `m49-leave-req-${request.id}`;
  const dateRange =
    request.from === request.to
      ? calendarDate(request.from)
      : t("m49.requests.dateRange", {
          from: calendarDate(request.from),
          to: calendarDate(request.to),
        });
  return (
    <li className="min-w-0 rounded-lg border border-border-default bg-bg-surface p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={headingId} className="break-words font-semibold text-text-primary">
              {person ?? leaveType}
            </h3>
            <Badge tone={LEAVE_STATUS_TONE[request.status]}>
              {t(`m49.leaveStatus.${camel(request.status)}`)}
            </Badge>
          </div>
          <p className="text-body-sm text-text-secondary">
            {person && <>{leaveType} · </>}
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
          onClick={onToggle}
        >
          {t(isOpen ? "m49.requests.hideDetails" : "m49.requests.viewDetails")}
        </Button>
      </div>
      {isOpen && (
        <LeaveRequestDetail
          requestId={request.id}
          ownStaffProfileId={ownStaffProfileId}
          onNotice={onNotice}
        />
      )}
    </li>
  );
}
