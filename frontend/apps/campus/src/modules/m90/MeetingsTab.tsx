import type { GovernanceMeeting } from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useGovernanceBodies,
  useGovernanceMeetings,
  useGovernanceMinutes,
  useGovernanceResolutions,
} from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useRef, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { MeetingActions } from "./MeetingActions";
import { MinutesActions } from "./MinutesActions";

const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

export function MeetingsTab({
  online,
  canManage,
}: {
  readonly online: boolean;
  readonly canManage: boolean;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const bodies = useGovernanceBodies();
  const meetings = useGovernanceMeetings();
  const [selected, setSelected] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const detailsId = useId();
  const names = new Map(bodies.data?.items.map(({ id, name }) => [id, name]));

  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <h2 className="text-section-title font-semibold">{t("m90.meeting.bodies")}</h2>
        {!bodies.data ? (
          <TimeQueryState query={bodies} />
        ) : bodies.data.items.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul aria-label={t("m90.meeting.bodies")} className="grid gap-2 sm:grid-cols-2">
            {bodies.data.items.map((body) => (
              <li className={card} key={body.id}>
                <h3 className="font-semibold">{body.name}</h3>
                <Badge>{t(`m90.meeting.kind.${camel(body.kind)}`)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3">
        <h2 ref={heading} tabIndex={-1} className="text-section-title font-semibold">
          {t("m90.tab.meetings")}
        </h2>
        {canManage && bodies.data && (
          <MeetingActions bodies={bodies.data.items} online={online} focusTarget={heading} />
        )}
        {!meetings.data ? (
          <TimeQueryState query={meetings} />
        ) : meetings.data.items.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul aria-label={t("m90.tab.meetings")} className="space-y-2">
            {meetings.data.items.map((meeting) => {
              const expanded = selected === meeting.id;
              return (
                <li className={card} key={meeting.id}>
                  <h3 className="font-semibold">{meeting.title}</h3>
                  <p>{names.get(meeting.bodyId)}</p>
                  <p>{formatDateTime(meeting.startsAt, { locale: safeLocale, timeZone })}</p>
                  <Badge>{t(`m90.meeting.status.${meeting.status}`)}</Badge>
                  <div>
                    <Button
                      variant="secondary"
                      className="min-h-11"
                      aria-expanded={expanded}
                      aria-controls={expanded ? detailsId : undefined}
                      onClick={() => setSelected(expanded ? null : meeting.id)}
                    >
                      {t(expanded ? "m90.action.hideDetails" : "m90.action.viewDetails")}
                    </Button>
                  </div>
                  {expanded && (
                    <div id={detailsId}>
                      <MeetingDetail meeting={meeting} online={online} canManage={canManage} />
                    </div>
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

function MeetingDetail({
  meeting,
  online,
  canManage,
}: {
  readonly meeting: GovernanceMeeting;
  readonly online: boolean;
  readonly canManage: boolean;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const number = (value: number) => formatNumber(value, safeLocale);
  const resolutions = useGovernanceResolutions(meeting.id);
  const minutes = useGovernanceMinutes(meeting.id);
  const agendaHeading = useRef<HTMLHeadingElement>(null);
  const minutesHeading = useRef<HTMLHeadingElement>(null);
  const visibleMinutes = minutes.data?.items.filter(
    (row) => canManage || row.status === "approved",
  );

  return (
    <div className="space-y-4 border-t border-border-default pt-3">
      <section className="space-y-2">
        <h4 ref={agendaHeading} tabIndex={-1} className="font-semibold">
          {t("m90.meeting.agenda")}
        </h4>
        <ol className="list-decimal space-y-1 ps-5" aria-label={t("m90.meeting.agenda")}>
          {meeting.agenda.map(({ order, title }) => (
            <li key={order}>{title}</li>
          ))}
        </ol>
        {canManage && (
          <MeetingActions meeting={meeting} online={online} focusTarget={agendaHeading} />
        )}
      </section>
      <section className="space-y-2">
        <h4 className="font-semibold">{t("m90.meeting.resolutions")}</h4>
        {!resolutions.data ? (
          <TimeQueryState query={resolutions} />
        ) : resolutions.data.items.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul className="space-y-2" aria-label={t("m90.meeting.resolutions")}>
            {resolutions.data.items.map((row) => (
              <li className={card} key={row.id}>
                <p className="font-semibold">{row.number}</p>
                <Badge>{t(`m90.meeting.outcome.${row.outcome}`)}</Badge>
                <p className="whitespace-pre-wrap">{row.text}</p>
                <p>
                  {t("m90.meeting.votes", {
                    for: number(row.votesFor),
                    against: number(row.votesAgainst),
                    abstain: number(row.abstentions),
                  })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-2">
        <h4 ref={minutesHeading} tabIndex={-1} className="font-semibold">
          {t("m90.minutes.title")}
        </h4>
        {!visibleMinutes ? (
          <TimeQueryState query={minutes} />
        ) : visibleMinutes.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul className="space-y-2" aria-label={t("m90.minutes.title")}>
            {visibleMinutes.map((row) => (
              <li className={card} key={row.id}>
                <p>{t("m90.policy.version", { number: number(row.version) })}</p>
                <Badge>{t(`m90.policy.status.${row.status}`)}</Badge>
                {row.approvedAt && (
                  <p>
                    {t("m90.minutes.approvedAt", {
                      date: formatDateTime(row.approvedAt, { locale: safeLocale, timeZone }),
                    })}
                  </p>
                )}
                {canManage && (
                  <MinutesActions minutes={row} online={online} focusTarget={minutesHeading} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
