import {
  AlumniEventModeSchema,
  AlumniEventStatusSchema,
  type AlumniEvent,
  type AlumniEventMode,
  type AlumniEventStatus,
} from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useAlumniEvents } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "./AlumniTab";
import { EventDialog } from "./EventDialogs";
import { WriteNotice } from "./DialogFooter";

const MODE_TONE: Readonly<Record<AlumniEventMode, "brand" | "info" | "neutral">> = {
  in_person: "brand",
  online: "info",
  hybrid: "neutral",
};

const STATUS_TONE: Readonly<Record<AlumniEventStatus, "neutral" | "info" | "danger" | "success">> =
  {
    draft: "neutral",
    published: "info",
    cancelled: "danger",
    completed: "success",
  };

/** Alumni events (M70, `m70.alumni.read`). Renders events in server order. */
export function EventsTab() {
  const t = useText();
  const [status, setStatus] = useState<AlumniEventStatus | "">("");
  const [mode, setMode] = useState<AlumniEventMode | "">("");

  const events = useAlumniEvents({
    ...(status === "" ? {} : { status }),
    ...(mode === "" ? {} : { mode }),
  });

  const statusOptions = [
    { value: "", label: t("m70.filter.allStatuses") },
    ...AlumniEventStatusSchema.options.map((value) => ({
      value,
      label: t(`m70.event.status.${camel(value)}`),
    })),
  ];

  const modeOptions = [
    { value: "", label: t("m70.filter.allModes") },
    ...AlumniEventModeSchema.options.map((value) => ({
      value,
      label: t(`m70.event.mode.${camel(value)}`),
    })),
  ];

  const rows = events.data?.items ?? null;

  return (
    <WriteNotice>
      <section className="space-y-4">
        <h2 className="text-section-title font-semibold">{t("m70.tab.events")}</h2>
        <EventDialog />
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-44 max-w-xs flex-1">
            <Select
              label={t("m70.filter.status")}
              options={statusOptions}
              value={status}
              onChange={(event) => setStatus(event.target.value as AlumniEventStatus | "")}
            />
          </div>
          <div className="min-w-44 max-w-xs flex-1">
            <Select
              label={t("m70.filter.mode")}
              options={modeOptions}
              value={mode}
              onChange={(event) => setMode(event.target.value as AlumniEventMode | "")}
            />
          </div>
        </div>
        {!rows ? (
          <TimeQueryState query={events} />
        ) : rows.length === 0 ? (
          <EmptyState title={t("m70.event.empty")} />
        ) : (
          <ul aria-label={t("m70.tab.events")} className="space-y-3">
            {rows.map((item) => (
              <EventCard key={item.id} event={item} />
            ))}
          </ul>
        )}
      </section>
    </WriteNotice>
  );
}

function EventCard({ event }: { readonly event: AlumniEvent }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{event.title}</h3>
        <Badge tone={MODE_TONE[event.mode]}>{t(`m70.event.mode.${camel(event.mode)}`)}</Badge>
        <Badge tone={STATUS_TONE[event.status]}>
          {t(`m70.event.status.${camel(event.status)}`)}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-text-secondary">
        <span>
          {t("m70.event.when", {
            starts: formatDateTime(event.startsAt, { locale: safeLocale, timeZone }),
            ends: formatDateTime(event.endsAt, { locale: safeLocale, timeZone }),
          })}
        </span>
        <span>{t("m70.event.venue", { venue: event.venue ?? t("m70.event.venueOnline") })}</span>
        <span>
          {event.capacity !== null
            ? t("m70.event.capacity", { count: formatNumber(event.capacity, safeLocale) })
            : t("m70.event.noLimit")}
        </span>
      </div>
      <EventDialog event={event} />
    </li>
  );
}
