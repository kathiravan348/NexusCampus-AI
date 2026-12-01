import type { QuestionResult, Survey, SurveyQuestion } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { ApiRequestError, useSurveyResults } from "@nexus/services";
import { EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";

/** True when the server hides a faculty survey's results from this viewer (it answers 404). */
export function isRestricted(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 404;
}

function Counts({ question, result }: { question: SurveyQuestion; result: QuestionResult }) {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const distribution = result.distribution ?? {};
  const rows =
    question.type === "rating"
      ? Array.from({ length: question.scaleMax }, (_, index) => ({
          label: formatNumber(index + 1, safe),
          count: distribution[String(index + 1)] ?? 0,
        }))
      : question.type === "text"
        ? []
        : question.options.map((option, index) => ({
            label: option,
            count: distribution[String(index)] ?? 0,
          }));
  return (
    <>
      {question.type === "rating" && result.average !== null && (
        <p className="font-semibold">
          {t("m44.results.average", {
            average: formatNumber(result.average, safe, { maximumFractionDigits: 1 }),
            max: question.scaleMax,
          })}
        </p>
      )}
      <ul aria-label={t("m44.results.distribution")} className="space-y-1 text-body-sm">
        {rows.map((row) => (
          <li key={row.label} className="break-words">
            {t("m44.results.count", { label: row.label, count: row.count })}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Per-question results; groups below the minimum stay hidden, free text is never listed (G-6, V-7). */
export function SurveyResults({ survey }: { survey: Survey }) {
  const t = useText();
  const results = useSurveyResults(survey.id);

  if (results.isError && isRestricted(results.error))
    return <EmptyState title={t("m44.results.restricted")} />;
  if (!results.data || readFailed(results))
    return <LoadState {...(results.isError && { retry: results.refetch })} />;

  return (
    <section className="space-y-3" aria-labelledby="m44-results-title">
      <h2 id="m44-results-title" className="text-section-title font-semibold">
        {t("m44.results.title")}
      </h2>
      <ol className="space-y-3">
        {survey.questions.map((question) => {
          const result = results.data.items.find((row) => row.questionId === question.id);
          return (
            <li key={question.id} className="space-y-1 rounded-md border border-border-default p-3">
              <p className="break-words font-semibold">{question.prompt}</p>
              {question.type === "text" ? (
                <p className="text-body-sm text-text-secondary">{t("m44.results.text")}</p>
              ) : !result ? (
                <p className="text-body-sm text-text-secondary">{t("m44.results.none")}</p>
              ) : result.suppressed ? (
                <p className="text-body-sm">
                  {t("m44.results.suppressed", { min: result.minResponsesToShow })}
                </p>
              ) : (
                <>
                  <p className="text-body-sm text-text-secondary">
                    {t("m44.results.responses", { count: result.responseCount })}
                  </p>
                  <Counts question={question} result={result} />
                </>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
