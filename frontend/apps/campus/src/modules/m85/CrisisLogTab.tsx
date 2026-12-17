import type { CrisisLogEntry } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useCrisisLog, useEmergencyEvents } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, defaultEventId } from "./EventsTab";

/**
 * Crisis log (M85, `m85.emergency.manage` only). V-7: crisis text is personal data and is rendered in the list
 * only — never in a page title, URL, toast, live region or log.
 */
export function CrisisLogTab() {
  const t = useText();
  const [eventId, setEventId] = useState("");
  const events = useEmergencyEvents();
  const eventList = events.data?.items ?? [];
  const effectiveEventId =
    eventId !== "" && eventList.some((event) => event.id === eventId)
      ? eventId
      : defaultEventId(eventList);

  const eventOptions = eventList.map((event) => ({ value: event.id, label: event.title }));

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m85.tab.crisis")}</h2>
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
          <CrisisLogList eventId={effectiveEventId} />
        </>
      )}
    </section>
  );
}

function CrisisLogList({ eventId }: { readonly eventId: string }) {
  const t = useText();
  const entries = useCrisisLog(eventId);

  if (!entries.data) return <TimeQueryState query={entries} />;
  if (entries.data.items.length === 0) return <EmptyState title={t("common.empty")} />;

  return (
    <ul aria-label={t("m85.tab.crisis")} className="space-y-2">
      {entries.data.items.map((entry) => (
        <CrisisLogRow key={entry.id} entry={entry} />
      ))}
    </ul>
  );
}

function CrisisLogRow({ entry }: { readonly entry: CrisisLogEntry }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{t(`m85.crisis.kind.${entry.kind}`)}</Badge>
        <span className="text-body-sm text-text-secondary">
          {formatDateTime(entry.at, { locale: safeLocale, timeZone })}
        </span>
      </div>
      <p>{entry.text}</p>
    </li>
  );
}
