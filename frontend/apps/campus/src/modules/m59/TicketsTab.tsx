import type { MaintenanceTicketStatus, Room } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useMaintenanceAiTriages,
  useMaintenanceTicket,
  useMaintenanceTickets,
} from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { TicketActions } from "./TicketActions";
import { TicketForm } from "./TicketForm";
import { TriageDecision } from "./TriageDecision";

const PRIORITY_TONE = {
  low: "neutral",
  normal: "info",
  high: "warning",
  urgent: "danger",
} as const;

const TICKET_TONE = {
  open: "info",
  assigned: "info",
  in_progress: "info",
  on_hold: "warning",
  resolved: "success",
  closed: "neutral",
} as const;

const DECISION_TONE = {
  pending: "info",
  accepted: "success",
  edited: "warning",
  rejected: "danger",
} as const;

function TicketAiTriages({
  ticketId,
  ticketStatus,
}: {
  readonly ticketId: string;
  readonly ticketStatus: MaintenanceTicketStatus;
}) {
  const t = useText();
  const headingId = useId();
  const triages = useMaintenanceAiTriages(ticketId);

  return (
    <section aria-labelledby={headingId} className="space-y-2 border-t border-border-default pt-3">
      <h4 id={headingId} className="text-body-sm font-semibold text-text-primary">
        {t("m59.triage.title")}
      </h4>
      {!triages.data || readFailed(triages) ? (
        <TimeQueryState query={triages} />
      ) : triages.data.items.length === 0 ? (
        <EmptyState title={t("m59.triage.empty")} />
      ) : (
        <ul aria-labelledby={headingId} className="space-y-2">
          {triages.data.items.map((triage) => (
            <li
              key={triage.id}
              className="min-w-0 space-y-2 rounded-md border border-border-default p-3 text-body-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="font-semibold text-text-primary">{t("m59.triage.label")}</p>
                <Badge tone={DECISION_TONE[triage.decision]}>
                  {t(`m59.triageDecision.${camel(triage.decision)}`)}
                </Badge>
              </div>
              <p className="text-text-secondary">
                {t("m59.triage.category", {
                  category: t(`m59.category.${camel(triage.suggestedCategory)}`),
                })}
              </p>
              <p className="text-text-secondary">
                {t("m59.triage.priority", {
                  priority: t(`m59.priority.${camel(triage.suggestedPriority)}`),
                })}
              </p>
              <p className="font-semibold text-text-primary">{t("m59.triage.reasons")}</p>
              <ul
                aria-label={t("m59.triage.reasons")}
                className="list-disc space-y-1 ps-5 text-text-secondary"
              >
                {triage.reasons.map((reason, index) => (
                  <li key={index} className="break-words">
                    {reason}
                  </li>
                ))}
              </ul>
              {triage.decision === "pending" &&
                ticketStatus !== "resolved" &&
                ticketStatus !== "closed" && <TriageDecision triage={triage} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function TicketsTab({
  canManage,
  rooms,
  roomNames,
}: {
  readonly canManage: boolean;
  readonly rooms: readonly Room[];
  readonly roomNames: ReadonlyMap<string, string>;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const headingId = useId();
  const detailId = useId();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const paging = usePageState();
  const tickets = useMaintenanceTickets(pageOf(paging));
  const rows = readFailed(tickets) ? [] : (tickets.data?.items ?? []);
  const activeId = rows.some((ticket) => ticket.id === selectedId) ? selectedId : null;
  const detail = useMaintenanceTicket(activeId);

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-section-title font-semibold text-text-primary">
        {t("m59.tickets.title")}
      </h2>
      <TicketForm rooms={rooms} />
      {!tickets.data || readFailed(tickets) ? (
        <TimeQueryState query={tickets} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m59.tickets.empty")} />
      ) : (
        <ul aria-labelledby={headingId} className="space-y-3">
          {rows.map((ticket) => {
            const expanded = activeId === ticket.id;
            const roomName = ticket.roomId === null ? undefined : roomNames.get(ticket.roomId);
            const location = roomName ?? ticket.locationText ?? t("m59.tickets.unknownLocation");

            return (
              <li
                key={ticket.id}
                className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="font-semibold text-text-primary">
                    {t(`m59.category.${camel(ticket.category)}`)}
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={PRIORITY_TONE[ticket.priority]}>
                      {t("m59.tickets.priority", {
                        priority: t(`m59.priority.${camel(ticket.priority)}`),
                      })}
                    </Badge>
                    <Badge tone={TICKET_TONE[ticket.status]}>
                      {t(`m59.ticketStatus.${camel(ticket.status)}`)}
                    </Badge>
                  </div>
                </div>
                <p className="break-words text-body-sm text-text-secondary">{location}</p>
                <p className="text-body-sm text-text-secondary">
                  {t("m59.tickets.reported", {
                    date: formatDateTime(ticket.reportedAt, { locale: safeLocale, timeZone }),
                  })}
                </p>
                <Button
                  variant="secondary"
                  className="min-h-11"
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined}
                  onClick={() => setSelectedId(expanded ? null : ticket.id)}
                >
                  {t(expanded ? "m59.details.hide" : "m59.details.view")}
                </Button>
                {expanded && (
                  <div id={detailId} className="space-y-3 border-t border-border-default pt-3">
                    <h4 className="text-body-sm font-semibold text-text-primary">
                      {t("m59.details.title")}
                    </h4>
                    {!detail.data || readFailed(detail) ? (
                      <TimeQueryState query={detail} />
                    ) : (
                      <>
                        <p className="whitespace-pre-wrap break-words text-body-sm text-text-secondary">
                          {detail.data.description}
                        </p>
                        <p className="text-body-sm text-text-secondary">
                          {t("m59.details.photos", { count: detail.data.photoFileIds.length })}
                        </p>
                        {canManage && <TicketActions ticket={detail.data} />}
                        {canManage && (
                          <TicketAiTriages ticketId={ticket.id} ticketStatus={detail.data.status} />
                        )}
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={tickets.data} loading={tickets.isFetching} />
    </section>
  );
}
