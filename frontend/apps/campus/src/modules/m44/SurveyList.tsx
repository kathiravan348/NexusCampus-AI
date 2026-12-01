import type { Survey } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useSurveys } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";

const STATUS_TONE = {
  draft: "neutral",
  open: "success",
  closed: "info",
  archived: "neutral",
} as const;

/** Survey header facts: kind, audience, anonymity, status, dates and who a faculty survey is about. */
export function SurveyFacts({ survey }: { survey: Survey }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const staffName = useStaffName();
  const time = (instant: string) => formatDateTime(instant, { locale: safe, timeZone });
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[survey.status]}>{t(`m44.surveyStatus.${survey.status}`)}</Badge>
        <Badge tone="neutral">{t(`m44.kind.${camel(survey.kind)}`)}</Badge>
        <Badge tone="neutral">{t(`m44.audience.${survey.audience}`)}</Badge>
      </div>
      <p className="text-body-sm">{t(`m44.anonymity.${survey.anonymity}`)}</p>
      <p className="text-body-sm text-text-secondary">
        {t("m44.surveys.dates", { opens: time(survey.opensAt), closes: time(survey.closesAt) })}
      </p>
      {survey.subjectStaffProfileId && (
        <p className="text-body-sm text-text-secondary">
          {t("m44.surveys.about", { person: staffName(survey.subjectStaffProfileId) })}
        </p>
      )}
    </div>
  );
}

/** Every survey the viewer may see; "Open" shows its questions and results. */
export function SurveyList({ onOpen }: { onOpen: (survey: Survey) => void }) {
  const t = useText();
  const surveys = useSurveys();

  if (!surveys.data || readFailed(surveys))
    return <LoadState {...(surveys.isError && { retry: surveys.refetch })} />;
  if (surveys.data.items.length === 0) return <EmptyState title={t("m44.surveys.empty")} />;

  return (
    <ul aria-label={t("m44.surveys.label")} className="space-y-3">
      {surveys.data.items.map((row) => (
        <li
          key={row.id}
          className="flex flex-col gap-3 rounded-lg border border-border-default bg-bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0 space-y-1">
            <h2 id={`m44-survey-${row.id}`} className="break-words font-semibold">
              {row.title}
            </h2>
            <SurveyFacts survey={row} />
          </div>
          <Button
            variant="secondary"
            className="min-h-11 shrink-0"
            aria-describedby={`m44-survey-${row.id}`}
            onClick={() => onOpen(row)}
          >
            {t("m44.surveys.open")}
          </Button>
        </li>
      ))}
    </ul>
  );
}
