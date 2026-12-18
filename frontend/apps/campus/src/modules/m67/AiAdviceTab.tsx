import type { JobMatch, JobMatchBand, JobMatchDecision, ResumeReview } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useJobMatches,
  usePlacementApplications,
  usePlacementDrives,
  useResumeReviews,
} from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useMemo } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./DrivesTab";

const BAND_TONE: Readonly<Record<JobMatchBand, "success" | "info" | "neutral">> = {
  strong: "success",
  possible: "info",
  weak: "neutral",
};

const DECISION_TONE: Readonly<Record<JobMatchDecision, "neutral" | "success" | "danger">> = {
  pending: "neutral",
  shown: "success",
  dismissed: "danger",
};

/**
 * AI advice (M67, `m67.placement.read`; D192 rule 7, A-3…A-5, V-7).
 * Renders résumé reviews (learner's own only) and job matches strictly as the server scopes them.
 * Every row is labelled "AI suggestion — a person decides"; read-only (no decide controls).
 */
export function AiAdviceTab() {
  const t = useText();
  const reviews = useResumeReviews();
  const matches = useJobMatches();
  const drives = usePlacementDrives();
  const applications = usePlacementApplications();
  const staffName = useStaffName();

  const driveTitles = useMemo(
    () => new Map((drives.data?.items ?? []).map((drive) => [drive.id, drive.title])),
    [drives.data],
  );

  const applicationDriveIds = useMemo(
    () => new Map((applications.data?.items ?? []).map((app) => [app.id, app.driveId])),
    [applications.data],
  );

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-section-title font-semibold">{t("m67.ai.resumeReviews")}</h2>
        {!reviews.data ? (
          <TimeQueryState query={reviews} />
        ) : reviews.data.items.length === 0 ? (
          <EmptyState title={t("m67.ai.resumeReviewsEmpty")} />
        ) : (
          <ul aria-label={t("m67.ai.resumeReviews")} className="space-y-3">
            {reviews.data.items.map((review) => {
              const driveId =
                review.applicationId !== null
                  ? applicationDriveIds.get(review.applicationId)
                  : undefined;
              const linkedTitle =
                review.applicationId === null
                  ? t("m67.ai.general")
                  : ((driveId !== undefined ? driveTitles.get(driveId) : undefined) ??
                    t("m67.common.unknownDrive"));
              return <ResumeReviewCard key={review.id} review={review} linkedTitle={linkedTitle} />;
            })}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-section-title font-semibold">{t("m67.ai.jobMatches")}</h2>
        {!matches.data ? (
          <TimeQueryState query={matches} />
        ) : matches.data.items.length === 0 ? (
          <EmptyState title={t("m67.ai.jobMatchesEmpty")} />
        ) : (
          <ul aria-label={t("m67.ai.jobMatches")} className="space-y-3">
            {matches.data.items.map((match) => (
              <JobMatchCard
                key={match.id}
                match={match}
                driveTitle={driveTitles.get(match.driveId) ?? t("m67.common.unknownDrive")}
                deciderName={
                  match.decidedByStaffProfileId !== null
                    ? staffName(match.decidedByStaffProfileId)
                    : null
                }
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ResumeReviewCard({
  review,
  linkedTitle,
}: {
  readonly review: ResumeReview;
  readonly linkedTitle: string;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">{t("m67.ai.label")}</Badge>
          <span className="font-semibold text-text-primary">{linkedTitle}</span>
        </div>
        <span className="text-body-sm text-text-secondary">
          {formatDateTime(review.createdAt, { locale: safeLocale, timeZone })}
        </span>
      </div>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">{t("m67.ai.suggestions")}</p>
        <ul className="list-disc space-y-1 ps-5 text-body-sm text-text-primary">
          {review.suggestions.map((item) => (
            <li key={`${item.section}:${item.suggestion}`}>
              <span className="font-medium">{item.section}:</span> {item.suggestion}
            </li>
          ))}
        </ul>
      </div>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">{t("m67.ai.reasons")}</p>
        <ul className="list-disc space-y-1 ps-5 text-body-sm text-text-secondary">
          {review.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
    </li>
  );
}

function JobMatchCard({
  match,
  driveTitle,
  deciderName,
}: {
  readonly match: JobMatch;
  readonly driveTitle: string;
  readonly deciderName: string | null;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", match.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">{t("m67.ai.label")}</Badge>
          <span className="font-semibold text-text-primary">{driveTitle}</span>
          <Badge tone={BAND_TONE[match.band]}>{t(`m67.ai.band.${camel(match.band)}`)}</Badge>
          <Badge tone={DECISION_TONE[match.decision]}>
            {t(`m67.ai.decision.${camel(match.decision)}`)}
          </Badge>
        </div>
        <span className="text-body-sm text-text-secondary">{learnerName}</span>
      </div>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">{t("m67.ai.reasons")}</p>
        <ul className="list-disc space-y-1 ps-5 text-body-sm text-text-secondary">
          {match.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      <p className="text-body-sm text-text-secondary">
        {deciderName !== null && match.decidedAt !== null
          ? t("m67.ai.decidedBy", {
              name: deciderName,
              time: formatDateTime(match.decidedAt, { locale: safeLocale, timeZone }),
            })
          : t("m67.ai.notDecided")}
      </p>
    </li>
  );
}
