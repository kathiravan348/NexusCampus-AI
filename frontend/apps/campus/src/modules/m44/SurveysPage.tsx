import type { Survey } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSurveys } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { LastSynced } from "../../app/LastSynced";
import { SurveyFacts, SurveyList } from "./SurveyList";
import { SurveyResults } from "./SurveyResults";
import { ThemeSummaries } from "./ThemeSummaries";

/** Surveys & feedback (M44, L2 reads): surveys, suppressed results and AI theme summaries for staff. */
export function SurveysPage() {
  const t = useText();
  const surveys = useSurveys();
  const [open, setOpen] = useState<Survey | null>(null);

  return (
    <div className="min-w-0 space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m44.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m44.page.intro")}</p>
        <LastSynced updatedAt={surveys.dataUpdatedAt} />
      </header>
      {open ? (
        <div className="space-y-6">
          <Button variant="secondary" className="min-h-11" onClick={() => setOpen(null)}>
            {t("m44.surveys.back")}
          </Button>
          <section className="space-y-2" aria-labelledby="m44-open-title">
            <h2 id="m44-open-title" className="break-words text-section-title font-semibold">
              {open.title}
            </h2>
            <SurveyFacts survey={open} />
          </section>
          <SurveyResults survey={open} />
          <ThemeSummaries survey={open} />
        </div>
      ) : (
        <SurveyList onOpen={setOpen} />
      )}
    </div>
  );
}

export default SurveysPage;
