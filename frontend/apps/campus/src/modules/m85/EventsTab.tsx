import {
  EmergencyModeSchema,
  EmergencyStatusSchema,
  type EmergencyBroadcast,
  type EmergencyEvent,
  type EmergencyMode,
  type EmergencyStatus,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  ApiRequestError,
  useEmergencyBroadcasts,
  useEmergencyEvents,
  useMe,
} from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { EventActions, StartEventAction } from "./EventActions";

export const card = "min-w-0 space-y-1 break-words rounded-lg border border-border-default p-3";

export function defaultEventId(events: readonly EmergencyEvent[]): string {
  return events.find((event) => event.status === "active")?.id ?? events[0]?.id ?? "";
}

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM85Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/** Maps an M85 write error to a fixed message key; never echoes server text or user input (V-7). */
export function m85ErrorKey(
  error: unknown,
  options?: { readonly allowOffline?: boolean },
): MessageKey {
  if (!options?.allowOffline && typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m85.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "m85.action.conflict";
    if (error.status === 403) return "m85.action.forbidden";
    if (error.status === 404) return "m85.action.notFound";
    if (error.status === 422 || error.status === 400) return "m85.action.invalid";
  }
  return "m85.action.failed";
}

export function FormStatus({
  online,
  error,
}: {
  readonly online: boolean;
  readonly error: MessageKey | null;
}) {
  const t = useText();
  return (
    <>
      {!online && <p className="text-body-sm text-text-secondary">{t("m85.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </>
  );
}

/** Emergency events and the selected event's broadcasts (M85, `m85.emergency.read`). */
export function EventsTab() {
  const t = useText();
  const [status, setStatus] = useState<EmergencyStatus | "">("");
  const [mode, setMode] = useState<EmergencyMode | "">("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const events = useEmergencyEvents({
    ...(status === "" ? {} : { status }),
    ...(mode === "" ? {} : { mode }),
  });

  const statusOptions = [
    { value: "", label: t("m85.filter.allStatuses") },
    ...EmergencyStatusSchema.options.map((value) => ({
      value,
      label: t(`m85.event.status.${value}`),
    })),
  ];
  const modeOptions = [
    { value: "", label: t("m85.filter.allModes") },
    ...EmergencyModeSchema.options.map((value) => ({
      value,
      label: t(`m85.event.mode.${value}`),
    })),
  ];

  const items = events.data?.items ?? [];
  const activeSelection =
    selectedId !== null && items.some((event) => event.id === selectedId)
      ? selectedId
      : (items[0]?.id ?? null);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m85.tab.events")}</h2>
        <StartEventAction onNotice={setNotice} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="grid max-w-xl gap-3 sm:grid-cols-2">
        <Select
          label={t("m85.filter.status")}
          options={statusOptions}
          value={status}
          onChange={(event) => setStatus(event.target.value as EmergencyStatus | "")}
        />
        <Select
          label={t("m85.filter.mode")}
          options={modeOptions}
          value={mode}
          onChange={(event) => setMode(event.target.value as EmergencyMode | "")}
        />
      </div>
      {!events.data ? (
        <TimeQueryState query={events} />
      ) : items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <div className="space-y-4">
          <ul aria-label={t("m85.tab.events")} className="grid gap-2 sm:grid-cols-2">
            {items.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                selected={event.id === activeSelection}
                onSelect={() => setSelectedId(event.id)}
                onNotice={setNotice}
              />
            ))}
          </ul>
          {activeSelection !== null && <BroadcastList eventId={activeSelection} />}
        </div>
      )}
    </section>
  );
}

function EventCard({
  event,
  selected,
  onSelect,
  onNotice,
}: {
  readonly event: EmergencyEvent;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = (value: string) => formatDateTime(value, { locale: safeLocale, timeZone });
  const statusTone =
    event.status === "active" ? "danger" : event.status === "cancelled" ? "warning" : "neutral";

  return (
    <li className={card}>
      <h3>
        <button
          type="button"
          aria-pressed={selected}
          onClick={onSelect}
          className="min-h-11 w-full text-start font-semibold text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary rounded-md"
        >
          {event.title}
        </button>
      </h3>
      <div className="flex flex-wrap gap-2">
        <Badge>{t(`m85.event.kind.${event.kind}`)}</Badge>
        <Badge tone={event.mode === "real" ? "danger" : "warning"}>
          {t(`m85.event.mode.${event.mode}`)}
        </Badge>
        <Badge tone={statusTone}>{t(`m85.event.status.${event.status}`)}</Badge>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m85.event.startedAt", { time: time(event.startedAt) })}
      </p>
      {event.endedAt && (
        <p className="text-body-sm text-text-secondary">
          {t("m85.event.endedAt", { time: time(event.endedAt) })}
        </p>
      )}
      {event.campusId === null && (
        <p className="text-body-sm text-text-secondary">{t("m85.event.allCampuses")}</p>
      )}
      <EventActions event={event} onNotice={onNotice} />
    </li>
  );
}

function BroadcastList({ eventId }: { readonly eventId: string }) {
  const t = useText();
  const broadcasts = useEmergencyBroadcasts(eventId);

  return (
    <div className="space-y-2">
      <h3 className="text-body font-semibold text-text-primary">{t("m85.broadcast.heading")}</h3>
      {!broadcasts.data ? (
        <TimeQueryState query={broadcasts} />
      ) : broadcasts.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m85.broadcast.heading")} className="space-y-2">
          {broadcasts.data.items.map((broadcast) => (
            <BroadcastRow key={broadcast.id} broadcast={broadcast} />
          ))}
        </ul>
      )}
    </div>
  );
}

function BroadcastRow({ broadcast }: { readonly broadcast: EmergencyBroadcast }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <p className="text-body-sm text-text-secondary">
        {t("m85.broadcast.sentAt", {
          time: formatDateTime(broadcast.sentAt, { locale: safeLocale, timeZone }),
        })}
      </p>
      <div className="flex flex-wrap gap-2">
        {broadcast.channels.map((channel) => (
          <Badge key={channel}>{t(`m85.broadcast.channel.${channel}`)}</Badge>
        ))}
        {broadcast.audiences.map((audience) => (
          <Badge key={audience} tone="info">
            {t(`m85.broadcast.audience.${audience}`)}
          </Badge>
        ))}
        {broadcast.aiDraftId !== null && (
          <Badge tone="brand">{t("m85.broadcast.fromAiDraft")}</Badge>
        )}
      </div>
      <p>{broadcast.message}</p>
      <p className="text-body-sm text-text-secondary">
        {t("m85.broadcast.counts", {
          delivered: broadcast.delivered,
          queued: broadcast.queued,
          failed: broadcast.failed,
        })}
      </p>
    </li>
  );
}
