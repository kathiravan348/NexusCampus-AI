import type { ClassSession } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSessionBookings } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel, usePlanLearnerName } from "../m38/SupportPlanList";

const ACTIVE = new Set(["booked", "attended", "no_show"]);
const STATUS_TONE = {
  booked: "info",
  attended: "success",
  no_show: "warning",
  cancelled_by_learner: "neutral",
  cancelled_by_institution: "neutral",
} as const;

/** Bookings of one class session: who, status, whether a pack session was used, make-ups. */
export function SessionBookings({ session, title }: { session: ClassSession; title: string }) {
  const t = useText();
  const name = usePlanLearnerName();
  const bookings = useSessionBookings(session.id);

  return (
    <section className="min-w-0 space-y-3" aria-labelledby="m41-bookings-title">
      <h2 id="m41-bookings-title" className="break-words text-section-title font-semibold">
        {title}
      </h2>
      {!bookings.data || readFailed(bookings) ? (
        <LoadState {...(bookings.isError && { retry: bookings.refetch })} />
      ) : (
        <>
          <p>
            {t("m41.bookings.count", {
              booked: bookings.data.items.filter((row) => ACTIVE.has(row.status)).length,
              capacity: session.capacity,
            })}
          </p>
          {bookings.data.items.length === 0 ? (
            <EmptyState title={t("m41.bookings.empty")} />
          ) : (
            <ul aria-label={t("m41.bookings.label")} className="space-y-2">
              {bookings.data.items.map((row, index) => (
                <li key={row.id} className="space-y-1 rounded-md border border-border-default p-3">
                  <p className="break-words font-semibold">{name(row.learnerId, index)}</p>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={STATUS_TONE[row.status]}>
                      {t(`m41.bookingStatus.${camel(row.status)}`)}
                    </Badge>
                    {row.makeUpForBookingId && (
                      <Badge tone="info">{t("m41.bookings.makeUp")}</Badge>
                    )}
                  </div>
                  <p className="text-body-sm text-text-secondary">
                    {t(row.deductsSession ? "m41.bookings.deducts" : "m41.bookings.free")}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
