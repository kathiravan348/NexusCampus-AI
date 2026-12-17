import type { Reunification } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useEmergencyEvents, useRecordReunification, useReunifications } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, defaultEventId } from "./EventsTab";
import { ReleaseDialog } from "./ReleaseDialog";

/** Reunifications (M85, `m85.muster.record`). D192 rule 1: never show a learner name or id on screen. */
export function ReunificationsTab() {
  const t = useText();
  const [eventId, setEventId] = useState("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const events = useEmergencyEvents();
  const record = useRecordReunification();
  const eventList = events.data?.items ?? [];
  const effectiveEventId =
    eventId !== "" && eventList.some((event) => event.id === eventId)
      ? eventId
      : defaultEventId(eventList);
  const selectedEvent = eventList.find((event) => event.id === effectiveEventId);

  const eventOptions = eventList.map((event) => ({ value: event.id, label: event.title }));

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m85.tab.reunifications")}</h2>
        {effectiveEventId !== "" && (
          <ReleaseDialog
            eventId={effectiveEventId}
            disabled={!selectedEvent || selectedEvent.status === "cancelled"}
            record={record}
            onNotice={setNotice}
          />
        )}
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      {!events.data ? (
        <TimeQueryState query={events} />
      ) : eventList.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <>
          <div className="max-w-xs">
            <Select
              label={t("m85.filter.event")}
              options={eventOptions}
              value={effectiveEventId}
              onChange={(event) => setEventId(event.target.value)}
            />
          </div>
          <ReunificationList eventId={effectiveEventId} />
        </>
      )}
    </section>
  );
}

function ReunificationList({ eventId }: { readonly eventId: string }) {
  const t = useText();
  const reunifications = useReunifications({ eventId });

  if (!reunifications.data) return <TimeQueryState query={reunifications} />;
  if (reunifications.data.items.length === 0) return <EmptyState title={t("common.empty")} />;

  return (
    <ul aria-label={t("m85.tab.reunifications")} className="space-y-2">
      {reunifications.data.items.map((item) => (
        <ReunificationRow key={item.id} item={item} />
      ))}
    </ul>
  );
}

function ReunificationRow({ item }: { readonly item: Reunification }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <p className="font-semibold text-text-primary">{t("m85.muster.personKind.learner")}</p>
      <p className="text-body-sm text-text-secondary">
        {t("m85.reunification.releasedAt", {
          time: formatDateTime(item.releasedAt, { locale: safeLocale, timeZone }),
        })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Badge>{t(`m85.reunification.collector.${camel(item.collectorKind)}`)}</Badge>
        <Badge tone="info">{t(`m85.reunification.verification.${camel(item.verification)}`)}</Badge>
      </div>
      {item.deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m85.desk")}</p>
      )}
    </li>
  );
}
