import {
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPhone,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
} from "@nexus/i18n";
import {
  useApplicant,
  useCvScreeningSuggestions,
  useInterviews,
  useOffers,
  usePositions,
} from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { HrQueryState, useHrStaffName } from "./StaffList";

const STAGE_TONE = {
  applied: "neutral",
  screening: "info",
  interview: "info",
  offer: "warning",
  hired: "success",
  rejected: "danger",
  withdrawn: "neutral",
} as const;

const DECISION_TONE = { pending: "warning", accepted: "success", overridden: "info" } as const;
const INTERVIEW_TONE = {
  scheduled: "info",
  done: "success",
  cancelled: "neutral",
  no_show: "warning",
} as const;
const OFFER_TONE = {
  draft: "neutral",
  sent: "info",
  accepted: "success",
  declined: "danger",
  withdrawn: "warning",
} as const;

export interface ApplicantDetailProps {
  readonly applicantId: string;
  readonly onBack: () => void;
}

/**
 * Applicant detail (read-only): contact details (never shown in lists), CV metadata without
 * sha256 (V-7), AI CV screening suggestions labelled for human decision, interviews and offers.
 */
export function ApplicantDetail({ applicantId, onBack }: ApplicantDetailProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const dateTime = (instant: string) => formatDateTime(instant, { locale: safe, timeZone });
  const staffName = useHrStaffName();

  const applicant = useApplicant(applicantId);
  const suggestions = useCvScreeningSuggestions(applicantId);
  const interviews = useInterviews(applicantId);
  const offers = useOffers(applicantId);
  const positions = usePositions();

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return t("m47.cv.bytes", { value: formatNumber(bytes, safe) });
    if (bytes < 1024 * 1024) {
      return t("m47.cv.kilobytes", { value: formatNumber(Math.round(bytes / 1024), safe) });
    }
    return t("m47.cv.megabytes", {
      value: formatNumber(bytes / (1024 * 1024), safe, { maximumFractionDigits: 1 }),
    });
  };

  const positionTitle = (positionId: string) =>
    positions.data?.items.find((pos) => pos.id === positionId)?.title;

  return (
    <div className="min-w-0 space-y-6">
      <Button variant="secondary" className="min-h-11" onClick={onBack}>
        {t("m47.applicant.back")}
      </Button>

      {!applicant.data || readFailed(applicant) ? (
        <HrQueryState query={applicant} />
      ) : (
        <section
          aria-labelledby="m47-applicant-heading"
          className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="m47-applicant-heading"
              className="break-words text-section-title font-semibold text-text-primary"
            >
              {applicant.data.fullName}
            </h2>
            <Badge tone={STAGE_TONE[applicant.data.stage]}>
              {t(`m47.stage.${applicant.data.stage}`)}
            </Badge>
          </div>
          {applicant.data.rejectionReason && (
            <p className="text-body-sm text-text-secondary">
              {t("m47.applicant.rejection", {
                reason: t(`m47.rejectionReason.${camel(applicant.data.rejectionReason)}`),
              })}
            </p>
          )}
          <p className="break-all text-body-sm text-text-primary">
            {t("m47.applicant.email", { email: applicant.data.email })}
          </p>
          {applicant.data.phone && (
            <p className="text-body-sm text-text-primary">
              {t("m47.applicant.phone", { phone: formatPhone(applicant.data.phone) })}
            </p>
          )}
          <p className="break-words text-body-sm text-text-secondary">
            {applicant.data.cv
              ? t("m47.applicant.cv", {
                  fileName: applicant.data.cv.fileName,
                  size: formatSize(applicant.data.cv.sizeBytes),
                })
              : t("m47.applicant.noCv")}
          </p>
          <p className="text-body-sm text-text-secondary">
            {t("m47.applicant.retainUntil", { date: calendarDate(applicant.data.retainUntil) })}
          </p>
        </section>
      )}

      <section className="space-y-3" aria-labelledby="m47-screening-title">
        <h3 id="m47-screening-title" className="text-section-title font-semibold text-text-primary">
          {t("m47.screening.title")}
        </h3>
        {!suggestions.data || readFailed(suggestions) ? (
          <HrQueryState query={suggestions} />
        ) : suggestions.data.items.length === 0 ? (
          <EmptyState title={t("m47.screening.empty")} />
        ) : (
          <ul aria-label={t("m47.screening.label")} className="space-y-3">
            {suggestions.data.items.map((suggestion) => (
              <li
                key={suggestion.id}
                aria-label={t("m47.screening.aiLabel")}
                className="min-w-0 space-y-3 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="info">{t("m47.screening.aiLabel")}</Badge>
                  <Badge tone={DECISION_TONE[suggestion.decision]}>
                    {t(`m47.decision.${suggestion.decision}`)}
                  </Badge>
                  <Badge tone={suggestion.biasCheckPassed ? "success" : "danger"}>
                    {t(
                      suggestion.biasCheckPassed
                        ? "m47.screening.biasPassed"
                        : "m47.screening.biasFailed",
                    )}
                  </Badge>
                </div>
                <p className="font-medium text-text-primary">
                  {t("m47.screening.matchBand", {
                    band: t(`m47.matchBand.${suggestion.matchBand}`),
                  })}
                </p>
                <div className="space-y-1">
                  <h4 className="text-body-sm font-semibold text-text-primary">
                    {t("m47.screening.reasonsTitle")}
                  </h4>
                  <ul className="space-y-2">
                    {suggestion.reasons.map((reason, idx) => (
                      <li
                        key={`${suggestion.id}-${idx}`}
                        className="rounded-md bg-bg-ground p-3 text-body-sm"
                      >
                        <p className="break-words font-medium text-text-primary">
                          {reason.criterion}
                        </p>
                        <p className="break-words text-text-secondary">{reason.evidence}</p>
                      </li>
                    ))}
                  </ul>
                </div>
                {suggestion.decidedByStaffProfileId && suggestion.decidedAt && (
                  <p className="text-body-sm text-text-secondary">
                    {t("m47.screening.decidedBy", {
                      name: staffName(suggestion.decidedByStaffProfileId),
                      date: dateTime(suggestion.decidedAt),
                    })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="m47-interviews-title">
        <h3
          id="m47-interviews-title"
          className="text-section-title font-semibold text-text-primary"
        >
          {t("m47.interviews.title")}
        </h3>
        {!interviews.data || readFailed(interviews) ? (
          <HrQueryState query={interviews} />
        ) : interviews.data.items.length === 0 ? (
          <EmptyState title={t("m47.interviews.empty")} />
        ) : (
          <ul aria-label={t("m47.interviews.label")} className="space-y-3">
            {interviews.data.items.map((row) => (
              <li
                key={row.id}
                className="min-w-0 space-y-1 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-text-primary">
                    {t(`m47.interviewMode.${camel(row.mode)}`)}
                  </span>
                  <Badge tone={INTERVIEW_TONE[row.status]}>
                    {t(`m47.interviewStatus.${camel(row.status)}`)}
                  </Badge>
                </div>
                <p className="text-body-sm text-text-secondary">
                  {dateTime(row.scheduledAt)} ·{" "}
                  {t("m47.interviews.duration", {
                    minutes: formatNumber(row.durationMinutes, safe),
                  })}
                </p>
                {row.recommendation && (
                  <p className="text-body-sm text-text-primary">
                    {t("m47.interviews.recommendation", {
                      value: t(`m47.recommendation.${row.recommendation}`),
                    })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="m47-offers-title">
        <h3 id="m47-offers-title" className="text-section-title font-semibold text-text-primary">
          {t("m47.offers.title")}
        </h3>
        {!offers.data || readFailed(offers) ? (
          <HrQueryState query={offers} />
        ) : offers.data.items.length === 0 ? (
          <EmptyState title={t("m47.offers.empty")} />
        ) : (
          <ul aria-label={t("m47.offers.label")} className="space-y-3">
            {offers.data.items.map((row) => {
              const title = positionTitle(row.positionId);
              return (
                <li
                  key={row.id}
                  className="min-w-0 space-y-1 rounded-lg border border-border-default bg-bg-surface p-4"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={OFFER_TONE[row.status]}>
                      {t(`m47.offerStatus.${row.status}`)}
                    </Badge>
                    {title && <span className="font-semibold text-text-primary">{title}</span>}
                    <span className="text-body-sm text-text-primary">
                      {formatMoney(row.annualSalary, row.currency, safe)}
                    </span>
                  </div>
                  <p className="text-body-sm text-text-secondary">
                    {t("m47.offers.startDate", { date: calendarDate(row.startDate) })}
                    {row.sentAt && ` · ${t("m47.offers.sentAt", { date: dateTime(row.sentAt) })}`}
                    {row.respondedAt &&
                      ` · ${t("m47.offers.respondedAt", { date: dateTime(row.respondedAt) })}`}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
