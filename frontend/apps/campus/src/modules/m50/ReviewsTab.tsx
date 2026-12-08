import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useAppraisalCycles, useAppraisalReview, useAppraisalReviews } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState, useM49StaffName } from "../m49/StaffPicker";
import { useM50Permission, useM50ViewerProfile } from "./actionError";
import { AppraisalSuggestions } from "./ObservationsTab";
import { ReviewActions } from "./ReviewActions";

export function ReviewsTab({
  employmentId,
  manager,
  online,
}: {
  readonly employmentId: string | null;
  readonly manager: boolean;
  readonly online: boolean;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const staffName = useM49StaffName();
  const viewerId = useM50ViewerProfile();
  const directory = useM50Permission("m47.staff.read");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detailId = useId();
  const cycles = useAppraisalCycles();
  const reviews = useAppraisalReviews(null, employmentId);
  const rows = online && !readFailed(reviews) ? (reviews.data?.items ?? []) : [];
  const detail = useAppraisalReview(rows.some((row) => row.id === selectedId) ? selectedId : null);

  const availableCycles = readFailed(cycles) ? [] : (cycles.data?.items ?? []);
  const knownCycleIds = new Set(availableCycles.map((cycle) => cycle.id));
  const groups = availableCycles
    .map((cycle) => ({
      cycle,
      reviews: rows.filter((row) => row.appraisalCycleId === cycle.id),
    }))
    .filter((group) => manager || group.reviews.length > 0);
  const ungroupedReviews = rows.filter((row) => !knownCycleIds.has(row.appraisalCycleId));
  const dateTime = (instant: string) => formatDateTime(instant, { locale: safeLocale, timeZone });

  return (
    <div className="space-y-4">
      <div role="status" aria-live="polite" className="text-body-sm text-success-text">
        {notice && t(notice)}
      </div>
      {manager && (!cycles.data || readFailed(cycles)) && <TimeQueryState query={cycles} />}
      {manager && cycles.data?.items.length === 0 && !readFailed(cycles) && (
        <EmptyState title={t("m50.cycles.empty")} />
      )}
      {[...groups, { cycle: null, reviews: ungroupedReviews }].map(({ cycle, reviews: entries }) =>
        cycle || entries.length > 0 ? (
          <section key={cycle?.id ?? "ungrouped"} className="space-y-3">
            {cycle && (
              <div className="space-y-2 rounded-lg border border-border-default bg-bg-surface p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="break-words font-semibold text-text-primary">{cycle.name}</h2>
                  {manager && <Badge>{t(`m50.cycles.status.${camel(cycle.status)}`)}</Badge>}
                </div>
                {manager && (
                  <div className="space-y-1 text-body-sm text-text-secondary">
                    <p>
                      {t("m50.cycles.period", {
                        start: calendarDate(cycle.startsOn),
                        end: calendarDate(cycle.endsOn),
                      })}
                    </p>
                    <p>{t("m50.cycles.selfDue", { date: calendarDate(cycle.selfReviewDueOn) })}</p>
                    <p>
                      {t("m50.cycles.managerDue", { date: calendarDate(cycle.managerReviewDueOn) })}
                    </p>
                  </div>
                )}
              </div>
            )}
            {entries.length > 0 && (
              <ul aria-label={t("m50.tab.reviews")} className="space-y-3">
                {entries.map((row) => {
                  const expanded = selectedId === row.id;
                  const reviewerIndex = rows.findIndex(
                    (entry) => entry.reviewerStaffProfileId === row.reviewerStaffProfileId,
                  );
                  return (
                    <li
                      key={row.id}
                      tabIndex={-1}
                      className="space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
                    >
                      <Badge>{t(`m50.reviews.status.${camel(row.status)}`)}</Badge>
                      <div className="space-y-1 text-body-sm text-text-secondary">
                        <p className="break-words">
                          {t("m50.reviews.reviewer", {
                            name: staffName(row.reviewerStaffProfileId, reviewerIndex),
                          })}
                        </p>
                        {row.overallRating !== null && (
                          <p>
                            {t("m50.reviews.rating", {
                              rating: row.overallRating,
                              total: 5,
                            })}
                          </p>
                        )}
                        {row.completedAt && (
                          <p>{t("m50.reviews.completed", { date: dateTime(row.completedAt) })}</p>
                        )}
                        {row.signedOffAt && (
                          <p>{t("m50.reviews.signedOff", { date: dateTime(row.signedOffAt) })}</p>
                        )}
                      </div>
                      <Button
                        variant="secondary"
                        className="min-h-11"
                        aria-expanded={expanded}
                        aria-controls={expanded ? detailId : undefined}
                        onClick={() => setSelectedId(expanded ? null : row.id)}
                      >
                        {t(expanded ? "m50.details.hide" : "m50.details.view")}
                      </Button>
                      <ReviewActions
                        review={row}
                        cycleOpen={cycle?.status === "open"}
                        manager={manager}
                        directory={directory}
                        viewerId={viewerId}
                        onNotice={setNotice}
                      />
                      {expanded && (
                        <div
                          id={detailId}
                          className="space-y-3 border-t border-border-default pt-3"
                        >
                          <h3 className="text-body-sm font-semibold text-text-primary">
                            {t("m50.reviews.details")}
                          </h3>
                          {!detail.data || readFailed(detail) ? (
                            <TimeQueryState query={detail} />
                          ) : (
                            <dl className="space-y-2 text-body-sm text-text-primary">
                              <div>
                                <dt className="font-semibold">{t("m50.reviews.selfComments")}</dt>
                                <dd className="whitespace-pre-wrap break-words">
                                  {detail.data.selfComments ?? t("m50.details.noComments")}
                                </dd>
                              </div>
                              <div>
                                <dt className="font-semibold">
                                  {t("m50.reviews.managerComments")}
                                </dt>
                                <dd className="whitespace-pre-wrap break-words">
                                  {detail.data.managerComments ?? t("m50.details.noComments")}
                                </dd>
                              </div>
                            </dl>
                          )}
                          {manager && <AppraisalSuggestions reviewId={row.id} />}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : null,
      )}
      {!online ? (
        <EmptyState title={t("m50.offline.connect")} />
      ) : !reviews.data || readFailed(reviews) ? (
        <TimeQueryState query={reviews} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m50.reviews.empty")} />
      ) : null}
    </div>
  );
}
