import type { ClubMembership, EventRegistration } from "@nexus/contracts";
import {
  formatDate,
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  useCampusEvents,
  useClubMemberships,
  useClubs,
  useEventRegistrations,
} from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM64Permission } from "./actionError";
import { CheckInButton } from "./CheckInButton";
import { CLUB_ROLE_TONE } from "./ClubsTab";
import { card, PAYMENT_TONE, REG_STATUS_TONE } from "./EventsTab";
import { CancelRegistrationButton } from "./CancelRegistrationButton";
import { RegisterDialog } from "./RegistrationDialogs";

/**
 * Own registrations and club memberships (M64, `m64.events.read` without `m64.events.manage`).
 * Never renders `providerReference`, `walletEntryId`, `guestName` or raw ids (V-2, V-7).
 */
export function RegistrationsTab() {
  const t = useText();
  const online = useOnline();
  const canRegister = useM64Permission("m64.registration.create");
  const canManage = useM64Permission("m64.events.manage");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const paging = usePageState();
  const registrations = useEventRegistrations(pageOf(paging));
  const events = useCampusEvents();
  const membershipsPaging = usePageState();
  const memberships = useClubMemberships(pageOf(membershipsPaging));
  const clubs = useClubs({ active: true });

  const eventTitles = useMemo(
    () => new Map((events.data?.items ?? []).map((e) => [e.id, e.title])),
    [events.data],
  );
  const clubNames = useMemo(
    () => new Map((clubs.data?.items ?? []).map((c) => [c.id, c.name])),
    [clubs.data],
  );

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-section-title font-semibold">{t("m64.tab.registrations")}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <RegisterDialog events={events.data?.items ?? []} onNotice={setNotice} />
            {!online && (canRegister || canManage) && (
              <span className="text-body-sm text-text-secondary">{t("m64.action.offline")}</span>
            )}
          </div>
        </div>
        {notice && (
          <p role="status" className="text-body-sm text-success-text">
            {t(notice)}
          </p>
        )}
        {!registrations.data ? (
          <TimeQueryState query={registrations} />
        ) : registrations.data.items.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul aria-label={t("m64.tab.registrations")} className="space-y-3">
            {registrations.data.items.map((reg) => (
              <OwnRegistrationCard
                key={reg.id}
                registration={reg}
                eventTitle={eventTitles.get(reg.eventId) ?? t("m64.event.unknown")}
                onNotice={setNotice}
              />
            ))}
          </ul>
        )}
        <Pager state={paging} data={registrations.data} loading={registrations.isPlaceholderData} />
      </section>

      <section className="space-y-3">
        <h2 className="text-section-title font-semibold">{t("m64.registrations.memberships")}</h2>
        {!memberships.data ? (
          <TimeQueryState query={memberships} />
        ) : memberships.data.items.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul aria-label={t("m64.registrations.memberships")} className="space-y-3">
            {memberships.data.items.map((membership) => (
              <OwnMembershipCard
                key={membership.id}
                membership={membership}
                clubName={clubNames.get(membership.clubId) ?? t("m64.club.unknown")}
              />
            ))}
          </ul>
        )}
        <Pager
          state={membershipsPaging}
          data={memberships.data}
          loading={memberships.isPlaceholderData}
        />
      </section>
    </div>
  );
}

function OwnRegistrationCard({
  registration,
  eventTitle,
  onNotice,
}: {
  readonly registration: EventRegistration;
  readonly eventTitle: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", registration.attendeeRefId ?? "");

  const attendee =
    registration.attendeeKind === "learner"
      ? learnerName
      : registration.attendeeKind === "guardian" || registration.attendeeKind === "staff"
        ? t("m64.registration.you")
        : t("m64.registration.attendeeKind.guest");

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{eventTitle}</h3>
        <div className="flex flex-wrap gap-2">
          <Badge tone={REG_STATUS_TONE[registration.status]}>
            {t(`m64.registration.status.${camel(registration.status)}`)}
          </Badge>
          <Badge tone={PAYMENT_TONE[registration.payment]}>
            {t(`m64.registration.payment.${camel(registration.payment)}`)}
          </Badge>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
        <span>{t("m64.registration.attendee", { name: attendee })}</span>
        <span>{t("m64.registration.tickets", { count: registration.ticketCount })}</span>
        {registration.checkedInAt !== null && (
          <span>
            {t("m64.registration.checkedInAt", {
              time: formatDateTime(registration.checkedInAt, { locale: safeLocale, timeZone }),
            })}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <CheckInButton registration={registration} onNotice={onNotice} />
        <CancelRegistrationButton registration={registration} onNotice={onNotice} />
      </div>
    </li>
  );
}

function OwnMembershipCard({
  membership,
  clubName,
}: {
  readonly membership: ClubMembership;
  readonly clubName: string;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", membership.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{clubName}</h3>
        <Badge tone={CLUB_ROLE_TONE[membership.role]}>
          {t(`m64.club.role.${camel(membership.role)}`)}
        </Badge>
        {membership.leftOn !== null && <Badge tone="warning">{t("m64.club.leftBadge")}</Badge>}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
        <span>{learnerName}</span>
        <span>
          {t("m64.club.joinedOn", {
            date: formatDate(membership.joinedOn, { locale: safeLocale, timeZone }),
          })}
        </span>
        {membership.leftOn !== null && (
          <span>
            {t("m64.club.leftOn", {
              date: formatDate(membership.leftOn, { locale: safeLocale, timeZone }),
            })}
          </span>
        )}
      </div>
    </li>
  );
}
