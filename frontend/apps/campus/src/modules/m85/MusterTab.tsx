import {
  MusterPersonKindSchema,
  MusterStatusSchema,
  type MusterEntry,
  type MusterPersonKind,
  type MusterStatus,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  useEmergencyEvents,
  useMusterEntries,
  useRecordMusterEntry,
  useVisitorPasses,
} from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, defaultEventId } from "./EventsTab";
import { MusterMarkForm, type MusterRecordMutation } from "./MusterMarkForm";

const EMPTY_NAMES = new Map<string, string>();

const STATUS_TONE: Readonly<
  Record<MusterStatus, "success" | "danger" | "warning" | "neutral" | "info">
> = {
  safe: "success",
  missing: "danger",
  injured: "warning",
  off_site: "neutral",
  released: "info",
};

/**
 * Muster roll (M85, `m85.muster.record`). D192 rule 1: never show a learner or staff name or id on screen.
 * Visitor pass names are fetched only when the viewer holds `m60.visitor.read`.
 */
export function MusterTab({ canReadVisitors }: { readonly canReadVisitors: boolean }) {
  const t = useText();
  const [eventId, setEventId] = useState("");
  const [personKind, setPersonKind] = useState<MusterPersonKind | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const events = useEmergencyEvents();
  const record = useRecordMusterEntry();
  const eventList = events.data?.items ?? [];
  const effectiveEventId =
    eventId !== "" && eventList.some((event) => event.id === eventId)
      ? eventId
      : defaultEventId(eventList);
  const selectedEvent = eventList.find((event) => event.id === effectiveEventId);
  const canMark = selectedEvent?.status === "active";

  const eventOptions = eventList.map((event) => ({ value: event.id, label: event.title }));
  const kindOptions = [
    { value: "", label: t("m85.filter.allPeople") },
    ...MusterPersonKindSchema.options.map((value) => ({
      value,
      label: t(`m85.muster.personKind.${value}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m85.tab.muster")}</h2>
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
          <div className="grid max-w-xl gap-3 sm:grid-cols-2">
            <Select
              label={t("m85.filter.event")}
              options={eventOptions}
              value={effectiveEventId}
              onChange={(event) => setEventId(event.target.value)}
            />
            <Select
              label={t("m85.filter.personKind")}
              options={kindOptions}
              value={personKind}
              onChange={(event) => setPersonKind(event.target.value as MusterPersonKind | "")}
            />
          </div>
          {canReadVisitors ? (
            <MusterWithVisitors
              eventId={effectiveEventId}
              personKind={personKind}
              canMark={canMark}
              record={record}
              onNotice={setNotice}
            />
          ) : (
            <MusterRollList
              eventId={effectiveEventId}
              personKind={personKind}
              visitorNames={EMPTY_NAMES}
              canMark={canMark}
              record={record}
              onNotice={setNotice}
            />
          )}
        </>
      )}
    </section>
  );
}

function MusterWithVisitors({
  eventId,
  personKind,
  canMark,
  record,
  onNotice,
}: {
  readonly eventId: string;
  readonly personKind: MusterPersonKind | "";
  readonly canMark: boolean;
  readonly record: MusterRecordMutation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const passes = useVisitorPasses();
  const visitorNames = new Map(passes.data?.items.map((pass) => [pass.id, pass.visitorName]));
  return (
    <MusterRollList
      eventId={eventId}
      personKind={personKind}
      visitorNames={visitorNames}
      canMark={canMark}
      record={record}
      onNotice={onNotice}
    />
  );
}

function MusterRollList({
  eventId,
  personKind,
  visitorNames,
  canMark,
  record,
  onNotice,
}: {
  readonly eventId: string;
  readonly personKind: MusterPersonKind | "";
  readonly visitorNames: ReadonlyMap<string, string>;
  readonly canMark: boolean;
  readonly record: MusterRecordMutation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const entries = useMusterEntries({
    eventId,
    ...(personKind === "" ? {} : { personKind }),
    latest: true,
  });

  if (!entries.data) return <TimeQueryState query={entries} />;
  if (entries.data.items.length === 0) return <EmptyState title={t("common.empty")} />;

  const counts = new Map<MusterStatus, number>(MusterStatusSchema.options.map((s) => [s, 0]));
  for (const entry of entries.data.items) {
    counts.set(entry.status, (counts.get(entry.status) ?? 0) + 1);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {MusterStatusSchema.options.map((status) => (
          <Badge key={status} tone={STATUS_TONE[status]}>
            {t("m85.muster.summaryItem", {
              status: t(`m85.muster.status.${camel(status)}`),
              count: counts.get(status) ?? 0,
            })}
          </Badge>
        ))}
      </div>
      <ul aria-label={t("m85.tab.muster")} className="space-y-2">
        {entries.data.items.map((entry) => (
          <MusterRow
            key={entry.id}
            entry={entry}
            visitorName={
              entry.personKind === "visitor" ? visitorNames.get(entry.personRefId) : undefined
            }
            canMark={canMark}
            record={record}
            onNotice={onNotice}
          />
        ))}
      </ul>
    </div>
  );
}

function MusterRow({
  entry,
  visitorName,
  canMark,
  record,
  onNotice,
}: {
  readonly entry: MusterEntry;
  readonly visitorName: string | undefined;
  readonly canMark: boolean;
  readonly record: MusterRecordMutation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const label =
    entry.personKind === "visitor"
      ? (visitorName ?? t("m85.muster.personKind.visitor"))
      : t(`m85.muster.personKind.${entry.personKind}`);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-text-primary">{label}</p>
        <Badge tone={STATUS_TONE[entry.status]}>
          {t(`m85.muster.status.${camel(entry.status)}`)}
        </Badge>
      </div>
      {entry.assemblyPoint && (
        <p className="text-body-sm">
          {t("m85.muster.assemblyPoint", { point: entry.assemblyPoint })}
        </p>
      )}
      <p className="text-body-sm text-text-secondary">
        {formatDateTime(entry.at, { locale: safeLocale, timeZone })}
      </p>
      {entry.deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m85.desk")}</p>
      )}
      {canMark && <MusterMarkForm entry={entry} record={record} onNotice={onNotice} />}
    </li>
  );
}
