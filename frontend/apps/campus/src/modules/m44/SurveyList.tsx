import type { RoleProfile, Survey } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useAnsweredSurveys, useMe, useSession, useSurveys } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { dayIn, useStaffName } from "../m41/SessionSchedule";

const STATUS_TONE = {
  draft: "neutral",
  open: "success",
  closed: "info",
  archived: "neutral",
} as const;

const AUDIENCE_KIND = {
  learners: "learner",
  guardians: "guardian",
  staff: "staff",
} as const;

/**
 * True when this viewer can submit an answer now: the survey is open inside its window, not already answered, and the
 * viewer holds an active role profile for its audience in the current tenant on the institution's date.
 */
export function canAnswerSurvey(
  survey: Survey,
  roleProfiles: readonly RoleProfile[],
  tenantId: string | undefined,
  answeredIds: ReadonlySet<string>,
  timeZone: string,
  now = new Date(),
): boolean {
  if (survey.status !== "open" || answeredIds.has(survey.id)) return false;
  const nowMs = now.getTime();
  if (Date.parse(survey.opensAt) > nowMs || nowMs >= Date.parse(survey.closesAt)) return false;
  const today = dayIn(timeZone, now);
  const kind = AUDIENCE_KIND[survey.audience];
  return roleProfiles.some(
    (profile) =>
      profile.tenantId === tenantId &&
      profile.kind === kind &&
      profile.status === "active" &&
      profile.effectiveFrom <= today &&
      (profile.effectiveTo === null || profile.effectiveTo >= today),
  );
}

/** Survey header facts: status, answered mark, kind, audience, anonymity, dates and faculty subject. */
export function SurveyFacts({
  survey,
  answered = false,
}: {
  readonly survey: Survey;
  readonly answered?: boolean;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const staffName = useStaffName();
  const time = (instant: string) => formatDateTime(instant, { locale: safe, timeZone });
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[survey.status]}>{t(`m44.surveyStatus.${survey.status}`)}</Badge>
        {answered && <Badge tone="brand">{t("m44.surveys.answered")}</Badge>}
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

/** Every survey the viewer may see; marks answered ones and offers "Answer" when open and answerable. */
export function SurveyList({ onOpen }: { readonly onOpen: (survey: Survey) => void }) {
  const t = useText();
  const surveys = useSurveys();
  const answered = useAnsweredSurveys();
  const me = useMe();
  const tenantId = useSession().session?.tenantId;
  const { timeZone } = useRuntime();

  if (!surveys.data || readFailed(surveys) || answered.isLoading || me.isLoading)
    return <LoadState {...(surveys.isError && { retry: surveys.refetch })} />;
  if (surveys.data.items.length === 0) return <EmptyState title={t("m44.surveys.empty")} />;

  const answeredIds = new Set(answered.data?.surveyIds ?? []);
  const profiles = me.data?.roleProfiles ?? [];
  const now = new Date();

  return (
    <ul aria-label={t("m44.surveys.label")} className="space-y-3">
      {surveys.data.items.map((row) => {
        const isAnswered = answeredIds.has(row.id);
        const answerable =
          answered.data !== undefined &&
          canAnswerSurvey(row, profiles, tenantId, answeredIds, timeZone, now);
        return (
          <li
            key={row.id}
            className="flex flex-col gap-3 rounded-lg border border-border-default bg-bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-1">
              <h2 id={`m44-survey-${row.id}`} className="break-words font-semibold">
                {row.title}
              </h2>
              <SurveyFacts survey={row} answered={isAnswered} />
            </div>
            <Button
              variant={answerable ? "primary" : "secondary"}
              className="min-h-11 shrink-0"
              aria-describedby={`m44-survey-${row.id}`}
              onClick={() => onOpen(row)}
            >
              {t(answerable ? "m44.surveys.answer" : "m44.surveys.open")}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
