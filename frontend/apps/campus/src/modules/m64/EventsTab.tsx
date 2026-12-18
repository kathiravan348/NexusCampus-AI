import {
  CampusEventKindSchema,
  CampusEventStatusSchema,
  type CampusEvent,
  type CampusEventKind,
  type CampusEventStatus,
  type EventRegistration,
  type RegistrationStatus,
  type TicketPayment,
} from "@nexus/contracts";
import {
  formatDateTime,
  formatMoney,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useCampusEvents, useEventRegistrations } from "@nexus/services";
import { Badge, Button, EmptyState, Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { CheckInButton } from "./CheckInButton";
import { EventDialog, EventStatusActions } from "./EventDialog";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

const EVENT_STATUS_TONE: Readonly<
  Record<CampusEventStatus, "warning" | "success" | "danger" | "neutral">
> = {
  draft: "warning",
  published: "success",
  cancelled: "danger",
  completed: "neutral",
};

export const REG_STATUS_TONE: Readonly<
  Record<RegistrationStatus, "info" | "warning" | "danger" | "success" | "neutral">
> = {
  registered: "info",
  waitlisted: "warning",
  cancelled: "danger",
  attended: "success",
  no_show: "neutral",
};

export const PAYMENT_TONE: Readonly<Record<TicketPayment, "neutral" | "info" | "brand">> = {
  free: "neutral",
  wallet: "info",
  online: "brand",
};

/**
 * Campus events (M64, `m64.events.read`).
 * Registrations and guest names load only when a manager opens an event; never renders `providerReference`
 * or `walletEntryId` (V-2, V-7).
 */
export function EventsTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const online = useOnline();
  const [kind, setKind] = useState<CampusEventKind | "">("");
  const [status, setStatus] = useState<CampusEventStatus | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const events = useCampusEvents({
    ...(kind === "" ? {} : { kind }),
    ...(canManage && status !== "" ? { status } : {}),
    ...(from === "" ? {} : { from }),
    ...(to === "" ? {} : { to }),
  });

  const kindOptions = [
    { value: "", label: t("m64.filter.allKinds") },
    ...CampusEventKindSchema.options.map((value) => ({
      value,
      label: t(`m64.event.kind.${camel(value)}`),
    })),
  ];

  const statusOptions = [
    { value: "", label: t("m64.filter.allStatuses") },
    ...CampusEventStatusSchema.options.map((value) => ({
      value,
      label: t(`m64.event.status.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m64.tab.events")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <EventDialog onNotice={setNotice} />
          {!online && canManage && (
            <span className="text-body-sm text-text-secondary">{t("m64.action.offline")}</span>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" className="text-body-sm text-success-text">
          {t(notice)}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m64.filter.kind")}
            options={kindOptions}
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as CampusEventKind | "");
              setOpenId(null);
            }}
          />
        </div>
        {canManage && (
          <div className="min-w-44 max-w-xs flex-1">
            <Select
              label={t("m64.filter.status")}
              options={statusOptions}
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as CampusEventStatus | "");
                setOpenId(null);
              }}
            />
          </div>
        )}
        <div className="min-w-40 max-w-48 flex-1">
          <Input
            type="date"
            label={t("m64.filter.from")}
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setOpenId(null);
            }}
          />
        </div>
        <div className="min-w-40 max-w-48 flex-1">
          <Input
            type="date"
            label={t("m64.filter.to")}
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
              setOpenId(null);
            }}
          />
        </div>
      </div>
      {!events.data ? (
        <TimeQueryState query={events} />
      ) : events.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m64.tab.events")} className="space-y-3">
          {events.data.items.map((item) => {
            const open = openId === item.id;
            return (
              <EventCard
                key={item.id}
                event={item}
                canManage={canManage}
                open={open}
                onToggle={() => setOpenId(open ? null : item.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function EventCard({
  event,
  canManage,
  open,
  onToggle,
  onNotice,
}: {
  readonly event: CampusEvent;
  readonly canManage: boolean;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const audiences = event.audiences.map((a) => t(`m64.event.audience.${camel(a)}`)).join(", ");
  const price =
    event.ticketPrice === null || event.currency === null || event.ticketPrice === 0
      ? t("m64.event.free")
      : formatMoney(event.ticketPrice, event.currency, safeLocale);
  const capacity =
    event.capacity === null
      ? t("m64.event.noLimit")
      : t("m64.event.capacity", { count: event.capacity });

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{event.title}</h3>
            <Badge tone="neutral">{t(`m64.event.kind.${camel(event.kind)}`)}</Badge>
            <Badge tone={EVENT_STATUS_TONE[event.status]}>
              {t(`m64.event.status.${camel(event.status)}`)}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
            <span>{formatDateTime(event.startsAt, { locale: safeLocale, timeZone })}</span>
            <span>{event.venue}</span>
            <span>{price}</span>
            <span>{capacity}</span>
          </div>
          <p className="text-body-sm text-text-secondary">
            {t("m64.event.audiences", { list: audiences })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <EventDialog event={event} onNotice={onNotice} />
          <EventStatusActions event={event} onNotice={onNotice} />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            aria-expanded={open}
            onClick={onToggle}
          >
            {t(open ? "m64.event.hideDetails" : "m64.event.showDetails")}
          </Button>
        </div>
      </div>
      {open && (
        <div className="space-y-3 border-t border-border-default pt-2 text-body-sm">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-text-secondary">
            <span>
              {t("m64.event.startsAt", {
                time: formatDateTime(event.startsAt, { locale: safeLocale, timeZone }),
              })}
            </span>
            <span>
              {t("m64.event.endsAt", {
                time: formatDateTime(event.endsAt, { locale: safeLocale, timeZone }),
              })}
            </span>
          </div>
          {canManage && <EventRegistrationsList eventId={event.id} onNotice={onNotice} />}
        </div>
      )}
    </li>
  );
}

function EventRegistrationsList({
  eventId,
  onNotice,
}: {
  readonly eventId: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const registrations = useEventRegistrations({ eventId });
  const staffName = useStaffName();

  return (
    <div className="space-y-2">
      <h4 className="font-medium text-text-primary">{t("m64.event.registrationsHeading")}</h4>
      {!registrations.data ? (
        <TimeQueryState query={registrations} />
      ) : registrations.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m64.event.registrationsHeading")} className="space-y-2">
          {registrations.data.items.map((reg) => (
            <ManagerRegistrationRow
              key={reg.id}
              registration={reg}
              staffName={staffName}
              onNotice={onNotice}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function ManagerRegistrationRow({
  registration,
  staffName,
  onNotice,
}: {
  readonly registration: EventRegistration;
  readonly staffName: (id: string) => string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", registration.attendeeRefId ?? "");

  let attendeeLabel: string;
  if (registration.attendeeKind === "guest") {
    attendeeLabel = registration.guestName
      ? t("m64.registration.guestWithName", { name: registration.guestName })
      : t("m64.registration.attendeeKind.guest");
  } else if (registration.attendeeKind === "learner") {
    attendeeLabel = learnerName;
  } else if (registration.attendeeKind === "staff" && registration.attendeeRefId !== null) {
    attendeeLabel = staffName(registration.attendeeRefId);
  } else {
    attendeeLabel = t("m64.registration.attendeeKind.guardian");
  }

  return (
    <li className="min-w-0 space-y-1 rounded-md border border-border-default p-2.5 text-body-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-text-primary">{attendeeLabel}</span>
        <Badge tone="neutral">
          {t(`m64.registration.attendeeKind.${camel(registration.attendeeKind)}`)}
        </Badge>
        <Badge tone={REG_STATUS_TONE[registration.status]}>
          {t(`m64.registration.status.${camel(registration.status)}`)}
        </Badge>
        <Badge tone={PAYMENT_TONE[registration.payment]}>
          {t(`m64.registration.payment.${camel(registration.payment)}`)}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-text-secondary">
        <span>{t("m64.registration.tickets", { count: registration.ticketCount })}</span>
        {registration.checkedInAt !== null && (
          <span>
            {t("m64.registration.checkedInAt", {
              time: formatDateTime(registration.checkedInAt, { locale: safeLocale, timeZone }),
            })}
          </span>
        )}
      </div>
      <CheckInButton registration={registration} onNotice={onNotice} />
    </li>
  );
}
