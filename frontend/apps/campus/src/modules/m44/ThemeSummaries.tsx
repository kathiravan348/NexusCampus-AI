import type { Survey } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useSurveyThemes } from "@nexus/services";
import { Badge } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { isRestricted } from "./SurveyResults";

const SENTIMENT_TONE = {
  positive: "success",
  neutral: "neutral",
  negative: "warning",
  mixed: "info",
} as const;

/** AI summaries of free-text answers: themes only, never quotes, with their publication state (A-4). */
export function ThemeSummaries({ survey }: { survey: Survey }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const themes = useSurveyThemes(survey.id);

  if (themes.isError && isRestricted(themes.error)) return null;
  if (!themes.data || readFailed(themes))
    return <LoadState {...(themes.isError && { retry: themes.refetch })} />;
  const prompt = (questionId: string | null) =>
    survey.questions.find((question) => question.id === questionId)?.prompt ??
    t("m44.themes.wholeSurvey");

  return (
    <section className="space-y-3" aria-labelledby="m44-themes-title">
      <h2 id="m44-themes-title" className="text-section-title font-semibold">
        {t("m44.themes.title")}
      </h2>
      {themes.data.items.length === 0 && <p>{t("m44.themes.empty")}</p>}
      {themes.data.items.map((row) => (
        <article key={row.id} className="space-y-2 rounded-md border border-border-default p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="info">{t("m44.themes.ai")}</Badge>
            <span className="text-body-sm text-text-secondary">
              {row.publishedAt
                ? t("m44.themes.published", {
                    date: formatDate(row.publishedAt, { locale: safe, timeZone }),
                  })
                : t("m44.themes.draft")}
            </span>
          </div>
          <p className="break-words text-body-sm text-text-secondary">{prompt(row.questionId)}</p>
          <p className="text-body-sm">{t("m44.themes.based", { count: row.basedOnResponses })}</p>
          <p className="whitespace-pre-wrap break-words">{row.summary}</p>
          <ul aria-label={t("m44.themes.list")} className="space-y-1">
            {row.themes.map((theme) => (
              <li key={theme.label} className="flex flex-wrap items-center gap-2 text-body-sm">
                <span className="break-words">
                  {t("m44.themes.mentions", { label: theme.label, count: theme.mentionCount })}
                </span>
                <Badge tone={SENTIMENT_TONE[theme.sentiment]}>
                  {t(`m44.sentiment.${theme.sentiment}`)}
                </Badge>
              </li>
            ))}
          </ul>
        </article>
      ))}
    </section>
  );
}
