import type { RiskLevel, RiskScore } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useRiskScores } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, usePlanLearnerName } from "../m38/SupportPlanList";

export const LEVEL_TONE = { high: "danger", medium: "warning", low: "neutral" } as const;

/** AI risk scores the viewer may see, highest first; each one says it is an AI estimate. */
export function RiskScoreList({
  level,
  onOpen,
}: {
  level: RiskLevel | null;
  onOpen: (score: RiskScore) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const scores = useRiskScores(null, level);
  const name = usePlanLearnerName((scores.data?.items ?? []).map((row) => row.learnerId));

  if (readFailed(scores))
    return (
      <EmptyState
        tone="error"
        title={t("m46.list.error")}
        action={<Button onClick={() => void scores.refetch()}>{t("common.retry")}</Button>}
      />
    );
  if (!scores.data) return <p role="status">{t("common.loading")}</p>;
  if (scores.data.items.length === 0) return <EmptyState title={t("m46.list.empty")} />;

  const rows = [...scores.data.items].sort((a, b) => b.scoreBps - a.scoreBps);
  return (
    <ul aria-label={t("m46.list.label")} className="space-y-3">
      {rows.map((score, i) => (
        <li
          key={score.id}
          className="flex flex-col gap-3 rounded-lg border border-border-default bg-bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0 space-y-1">
            <h2 id={`m46-score-${score.id}`} className="font-semibold text-text-primary">
              {name(score.learnerId, i)}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={LEVEL_TONE[score.level]}>
                {t("m46.score.level", {
                  level: t(`m46.level.${score.level}`),
                  score: score.scoreBps / 10000,
                })}
              </Badge>
              <Badge tone="neutral">{t("m46.score.ai")}</Badge>
              <span className="text-body-sm text-text-secondary">
                {t(`m46.status.${score.status}`)}
              </span>
            </div>
            {score.factors[0] && (
              <p className="break-words text-body-sm text-text-primary">
                {t(`m46.factor.${camel(score.factors[0].code)}`)}
              </p>
            )}
            <p className="text-body-sm text-text-secondary">
              {t("m46.score.computed", {
                date: formatDate(score.computedAt, { locale: safe, timeZone }),
              })}
            </p>
          </div>
          <Button
            variant="secondary"
            className="min-h-11 shrink-0"
            aria-describedby={`m46-score-${score.id}`}
            onClick={() => onOpen(score)}
          >
            {t("m46.list.open")}
          </Button>
        </li>
      ))}
    </ul>
  );
}
