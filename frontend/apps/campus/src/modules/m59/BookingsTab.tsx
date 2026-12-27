import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import type { Room } from "@nexus/contracts";
import { useFacilityBookings } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useId } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { BookingActions } from "./BookingActions";
import { BookingForm } from "./BookingForm";

const BOOKING_TONE = {
  requested: "info",
  confirmed: "success",
  rejected: "danger",
  cancelled: "neutral",
} as const;

export interface BookingsTabProps {
  readonly rooms: readonly Room[];
  readonly roomNames: ReadonlyMap<string, string>;
  readonly canBook: boolean;
  readonly canManage: boolean;
  readonly viewerPersonId: string | null;
}

export function BookingsTab({
  rooms,
  roomNames,
  canBook,
  canManage,
  viewerPersonId,
}: BookingsTabProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const headingId = useId();
  const paging = usePageState();
  const bookings = useFacilityBookings(pageOf(paging));

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-section-title font-semibold text-text-primary">
        {t("m59.bookings.title")}
      </h2>
      {canBook && <BookingForm rooms={rooms} />}
      {!bookings.data || readFailed(bookings) ? (
        <TimeQueryState query={bookings} />
      ) : bookings.data.items.length === 0 ? (
        <EmptyState title={t("m59.bookings.empty")} />
      ) : (
        <ul aria-labelledby={headingId} className="space-y-3">
          {bookings.data.items.map((booking) => (
            <li
              key={booking.id}
              className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="min-w-0 break-words font-semibold text-text-primary">
                  {roomNames.get(booking.roomId) ?? t("m59.room.unknown")}
                </h3>
                <Badge tone={BOOKING_TONE[booking.status]}>
                  {t(`m59.bookingStatus.${camel(booking.status)}`)}
                </Badge>
              </div>
              <div className="space-y-1 break-words text-body-sm text-text-secondary">
                <p>{booking.purpose}</p>
                <p>
                  {t("m59.bookings.starts", {
                    date: formatDateTime(booking.startsAt, { locale: safeLocale, timeZone }),
                  })}
                </p>
                <p>
                  {t("m59.bookings.ends", {
                    date: formatDateTime(booking.endsAt, { locale: safeLocale, timeZone }),
                  })}
                </p>
                <p>
                  {booking.attendees === null
                    ? t("m59.bookings.noAttendeeCount")
                    : t("m59.bookings.attendees", {
                        count: formatNumber(booking.attendees, safeLocale),
                      })}
                </p>
                {booking.status === "rejected" && booking.rejectionNote !== null && (
                  <p>{t("m59.bookings.rejectionNote", { note: booking.rejectionNote })}</p>
                )}
              </div>
              <BookingActions
                booking={booking}
                canManage={canManage}
                viewerPersonId={viewerPersonId}
              />
            </li>
          ))}
        </ul>
      )}
      <Pager state={paging} data={bookings.data} loading={bookings.isFetching} />
    </section>
  );
}
