import { useText } from "@nexus/i18n";
import { useCoverAssignments, type useCoverRequests } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState, useM49StaffName } from "../m49/StaffPicker";
import { AssignmentActions } from "./AssignmentActions";
import { ProposalActions } from "./ProposalActions";

export function RequestsTab({
  query,
  manager,
  today,
}: {
  readonly query: ReturnType<typeof useCoverRequests>;
  readonly manager: boolean;
  readonly today: string;
}) {
  const t = useText();
  const staffName = useM49StaffName();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const assignments = useCoverAssignments(selectedId, null, selectedId !== null);
  if (!query.data) return <TimeQueryState query={query} />;
  if (query.data.items.length === 0) return <EmptyState title={t("m51.requests.empty")} />;

  return (
    <ul aria-label={t("m51.tab.requests")} className="space-y-3">
      {query.data.items.map((request, index) => {
        const expanded = selectedId === request.id;
        const panelId = `m51-request-${index}`;
        const rows = expanded
          ? assignments.data?.items.filter((row) => row.coverRequestId === request.id)
          : undefined;
        return (
          <li
            key={request.id}
            className="space-y-3 rounded-lg border border-border-default bg-bg-surface p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="break-words font-semibold text-text-primary">
                {staffName(request.absentStaffProfileId, index)}
              </h2>
              <Badge>{t(`m51.requestStatus.${camel(request.status)}`)}</Badge>
            </div>
            <ul
              aria-label={t("m51.requests.periods")}
              className="space-y-1 text-body-sm text-text-secondary"
            >
              {request.periods.map((period) => (
                <li key={period.timetableSlotId}>
                  {t("m51.period.hours", { start: period.startsAt, end: period.endsAt })}
                </li>
              ))}
            </ul>
            <Button
              variant="secondary"
              className="min-h-11"
              aria-expanded={expanded}
              aria-controls={panelId}
              onClick={() => setSelectedId(expanded ? null : request.id)}
            >
              {t(expanded ? "m51.requests.hideDetails" : "m51.requests.viewDetails")}
            </Button>
            <div id={panelId} hidden={!expanded}>
              {expanded && (
                <div className="space-y-4 border-t border-border-default pt-3">
                  <h3 className="font-semibold text-text-primary">
                    {t("m51.requests.assignments")}
                  </h3>
                  {!rows ? (
                    <TimeQueryState query={assignments} />
                  ) : (
                    <>
                      <ul className="space-y-3">
                        {request.periods.map((period) => {
                          const periodRows = rows.filter(
                            (row) => row.timetableSlotId === period.timetableSlotId,
                          );
                          return (
                            <li key={period.timetableSlotId} className="space-y-2">
                              <h4 className="font-semibold text-text-primary">
                                {t("m51.period.hours", {
                                  start: period.startsAt,
                                  end: period.endsAt,
                                })}
                              </h4>
                              {periodRows.length === 0 ? (
                                <p className="text-body-sm text-text-secondary">
                                  {t("m51.requests.unassigned")}
                                </p>
                              ) : (
                                <ul className="space-y-2">
                                  {periodRows.map((row, staffIndex) => (
                                    <li key={row.id} className="space-y-2">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="break-words text-text-primary">
                                          {staffName(row.coverStaffProfileId, staffIndex)}
                                        </span>
                                        <Badge>{t(`m51.source.${camel(row.source)}`)}</Badge>
                                        <Badge>
                                          {t(`m51.assignmentStatus.${camel(row.status)}`)}
                                        </Badge>
                                        <Badge>
                                          {t(
                                            row.notifiedAt
                                              ? "m51.assignment.alreadyNotified"
                                              : "m51.assignment.notNotified",
                                          )}
                                        </Badge>
                                      </div>
                                      {manager && request.status !== "cancelled" && (
                                        <AssignmentActions assignment={row} mode="manager" />
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                      {manager && (
                        <ProposalActions request={request} assignments={rows} today={today} />
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
