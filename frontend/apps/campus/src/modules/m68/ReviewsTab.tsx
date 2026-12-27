import type { EmployerReview, EmployerReviewStage } from "@nexus/contracts";
import {
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useEmployerReviews, useInternships, useInternshipsByIds } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { useM68Permission } from "./actionError";
import { EmployerReviewDialog } from "./EmployerReviewDialog";
import { card, internshipLabel } from "./InternshipsTab";

const STAGE_TONE: Readonly<Record<EmployerReviewStage, "info" | "success">> = {
  mid: "info",
  final: "success",
};

/**
 * Employer reviews (M68, `m68.internship.read`).
 * Renders reviews strictly as the server scopes and orders them, with worded ratings ("n of 5").
 */
export function ReviewsTab() {
  const t = useText();
  const online = useOnline();
  const canManage = useM68Permission("m68.internship.manage");
  const canApprove = useM68Permission("m68.logbook.approve");
  const [internshipId, setInternshipId] = useState("");
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const internships = useInternships();
  const reviewsFilter = internshipId === "" ? {} : { internshipId };
  const paging = usePageState(JSON.stringify(reviewsFilter));
  const reviews = useEmployerReviews({ ...reviewsFilter, ...pageOf(paging) });

  const shownInternships = useInternshipsByIds(
    (reviews.data?.items ?? []).map((row) => row.internshipId),
  );
  const labelOf = (id: string) => {
    const row = shownInternships.get(id);
    return row ? internshipLabel(row) : t("m68.common.unknownInternship");
  };
  const internshipOptions = [
    { value: "", label: t("m68.filter.allInternships") },
    ...(internships.data?.items ?? []).map((row) => ({
      value: row.id,
      label: internshipLabel(row),
    })),
  ];

  const rows = reviews.data?.items ?? null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-section-title font-semibold">{t("m68.tab.reviews")}</h2>
        {(canManage || canApprove) && (
          <div className="flex flex-wrap items-center gap-3">
            <EmployerReviewDialog
              internships={internships.data?.items ?? []}
              reviews={rows ?? []}
              onNotice={setNotice}
            />
            {!online && (
              <p className="text-body-sm text-text-secondary">{t("m68.action.offline")}</p>
            )}
          </div>
        )}
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="max-w-xs">
        <Select
          label={t("m68.filter.internship")}
          options={internshipOptions}
          value={internshipId}
          onChange={(event) => setInternshipId(event.target.value)}
        />
      </div>
      {!rows ? (
        <TimeQueryState query={reviews} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m68.review.empty")} />
      ) : (
        <ul aria-label={t("m68.tab.reviews")} className="space-y-3">
          {rows.map((review) => (
            <EmployerReviewCard
              key={review.id}
              review={review}
              internshipText={labelOf(review.internshipId)}
            />
          ))}
        </ul>
      )}
      <Pager state={paging} data={reviews.data} loading={reviews.isPlaceholderData} />
    </section>
  );
}

function EmployerReviewCard({
  review,
  internshipText,
}: {
  readonly review: EmployerReview;
  readonly internshipText: string;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  const recommendText =
    review.recommendHire === true
      ? t("m68.review.recommendYes")
      : review.recommendHire === false
        ? t("m68.review.recommendNo")
        : t("m68.review.recommendNotStated");

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-text-primary">{internshipText}</h3>
          <Badge tone={STAGE_TONE[review.stage]}>
            {t(`m68.review.stage.${camel(review.stage)}`)}
          </Badge>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
          <span>
            {t("m68.review.submittedVia", {
              channel: t(`m68.review.channel.${camel(review.submittedVia)}`),
            })}
          </span>
          <span>
            {t("m68.review.submittedAt", {
              time: formatDateTime(review.submittedAt, { locale: safeLocale, timeZone }),
            })}
          </span>
        </div>
      </div>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">
          {t("m68.review.ratingsLabel")}
        </p>
        <ul className="list-disc space-y-1 ps-5 text-body-sm text-text-primary">
          {review.ratings.map((rating) => (
            <li key={rating.criterion}>
              <span className="font-medium">{rating.criterion}:</span>{" "}
              {t("m68.review.scoreOfFive", {
                score: formatNumber(rating.score, safeLocale),
              })}
            </li>
          ))}
        </ul>
      </div>
      <div className="space-y-1 text-body-sm text-text-secondary">
        <p>{t("m68.review.recommendLabel", { value: recommendText })}</p>
        <p>
          {t("m68.review.commentsLabel", {
            comments: review.comments ?? t("m68.common.none"),
          })}
        </p>
      </div>
    </li>
  );
}
