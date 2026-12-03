import type { Survey } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useAnsweredSurveys, useMe, useSession, useSurveys } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";
import { SurveyAnswerForm } from "./SurveyAnswerForm";
import { canAnswerSurvey, SurveyFacts, SurveyList } from "./SurveyList";
import { SurveyResults } from "./SurveyResults";
import { ThemeSummaries } from "./ThemeSummaries";

interface OpenedSurvey {
  readonly survey: Survey;
  readonly canAnswer: boolean;
}

/** Surveys & feedback (M44, L2): answer open surveys offline and view results when permitted. */
export function SurveysPage() {
  const t = useText();
  const surveys = useSurveys();
  const answered = useAnsweredSurveys();
  const me = useMe();
  const tenantId = useSession().session?.tenantId;
  const { timeZone } = useRuntime();
  const [opened, setOpened] = useState<OpenedSurvey | null>(null);

  const answeredIds = new Set(answered.data?.surveyIds ?? []);
  const canReadResults = me.data?.permissions.includes("m44.results.read") ?? false;

  function openSurvey(survey: Survey) {
    setOpened({
      survey,
      canAnswer:
        answered.data !== undefined &&
        canAnswerSurvey(survey, me.data?.roleProfiles ?? [], tenantId, answeredIds, timeZone),
    });
  }

  return (
    <div className="min-w-0 space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m44.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m44.page.intro")}</p>
        <LastSynced updatedAt={surveys.dataUpdatedAt} />
      </header>
      {opened ? (
        <div className="space-y-6">
          <Button variant="secondary" className="min-h-11" onClick={() => setOpened(null)}>
            {t("m44.surveys.back")}
          </Button>
          <section className="space-y-2" aria-labelledby="m44-open-title">
            <h2 id="m44-open-title" className="break-words text-section-title font-semibold">
              {opened.survey.title}
            </h2>
            <SurveyFacts survey={opened.survey} answered={answeredIds.has(opened.survey.id)} />
          </section>
          {opened.canAnswer && <SurveyAnswerForm key={opened.survey.id} survey={opened.survey} />}
          {canReadResults && <SurveyResults survey={opened.survey} />}
          {canReadResults && <ThemeSummaries survey={opened.survey} />}
        </div>
      ) : (
        <SurveyList onOpen={openSurvey} />
      )}
    </div>
  );
}

export default SurveysPage;
