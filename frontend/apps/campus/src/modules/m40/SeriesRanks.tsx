import type { TestSeries } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useOnlineTests, useTestSeriesRanks } from "@nexus/services";
import { EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { usePlanLearnerName } from "../m38/SupportPlanList";

/** Ranks and percentiles of one test in a series (staff view; scores are signed for negative marking). */
export function SeriesRanks({ series }: { series: TestSeries }) {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const tests = useOnlineTests();
  const ranks = useTestSeriesRanks(series.id);
  const [choice, setChoice] = useState("");
  const testId = series.testIds.includes(choice) ? choice : series.testIds[0]!;
  const test = tests.data?.items.find((row) => row.id === testId);
  const points = (value: number) => formatNumber(value, safe, { maximumFractionDigits: 2 });

  const rows = (ranks.data?.items ?? [])
    .filter((row) => row.testId === testId)
    .sort((a, b) => a.rank - b.rank);
  const name = usePlanLearnerName(rows.map((row) => row.learnerId));

  return (
    <section className="min-w-0 space-y-4" aria-labelledby="m40-ranks-title">
      <h2 id="m40-ranks-title" className="text-section-title font-semibold text-text-primary">
        {series.name}
      </h2>
      <Select
        label={t("m40.ranks.test")}
        value={testId}
        onChange={(e) => setChoice(e.target.value)}
        options={series.testIds.map((id, index) => ({
          value: id,
          label:
            tests.data?.items.find((row) => row.id === id)?.title ??
            t("m40.ranks.testNumber", { number: index + 1 }),
        }))}
      />
      {!ranks.data || readFailed(ranks) ? (
        <LoadState {...(ranks.isError && { retry: ranks.refetch })} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m40.ranks.empty")} />
      ) : (
        <ol aria-label={t("m40.ranks.label")} className="space-y-2">
          {rows.map((row, index) => (
            <li
              key={row.learnerId}
              className="space-y-1 rounded-md border border-border-default p-3"
            >
              <p className="font-semibold">
                {t("m40.ranks.rank", {
                  rank: formatNumber(row.rank, safe),
                  participants: formatNumber(row.participants, safe),
                })}
              </p>
              <p>{name(row.learnerId, index)}</p>
              <p>
                {t("m40.ranks.score", {
                  score: points(row.scorePoints),
                  max: points(row.maxPoints),
                })}
              </p>
              <p>
                {t("m40.ranks.percentile", {
                  percentile: formatNumber(row.percentileBps / 100, safe, {
                    maximumFractionDigits: 2,
                  }),
                })}
              </p>
              {row.sectionScores.length > 0 && (
                <ul className="text-body-sm text-text-secondary">
                  {row.sectionScores.map((section, sectionIndex) => (
                    <li key={section.sectionId}>
                      {t("m40.ranks.section", {
                        section:
                          test?.sections.find((s) => s.id === section.sectionId)?.title ??
                          t("m40.ranks.sectionNumber", { number: sectionIndex + 1 }),
                        score: points(section.scorePoints),
                        max: points(section.maxPoints),
                      })}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
