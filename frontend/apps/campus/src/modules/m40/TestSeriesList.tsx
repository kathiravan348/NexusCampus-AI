import type { TestSeries } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useTestSeries } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { LoadState, readFailed } from "../m35/MasteryList";

const STATUS_TONE = { draft: "neutral", active: "success", completed: "info" } as const;

/** Every test series of the institute with its target exam, status and number of tests. */
export function TestSeriesList({ onOpen }: { onOpen: (series: TestSeries) => void }) {
  const t = useText();
  const series = useTestSeries();

  if (!series.data || readFailed(series))
    return <LoadState {...(series.isError && { retry: series.refetch })} />;
  if (series.data.items.length === 0) return <EmptyState title={t("m40.series.empty")} />;

  return (
    <ul aria-label={t("m40.series.label")} className="space-y-3">
      {series.data.items.map((row) => (
        <li
          key={row.id}
          className="flex flex-col gap-3 rounded-lg border border-border-default bg-bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0 space-y-1">
            <h2 id={`m40-series-${row.id}`} className="break-words font-semibold">
              {row.name}
            </h2>
            <p className="break-words text-body-sm text-text-secondary">
              {t("m40.series.meta", { code: row.code, exam: row.targetExam })}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS_TONE[row.status]}>{t(`m40.seriesStatus.${row.status}`)}</Badge>
              <span className="text-body-sm text-text-secondary">
                {t("m40.series.tests", { count: row.testIds.length })}
              </span>
            </div>
          </div>
          <Button
            variant="secondary"
            className="min-h-11 shrink-0"
            aria-describedby={`m40-series-${row.id}`}
            onClick={() => onOpen(row)}
          >
            {t("m40.series.open")}
          </Button>
        </li>
      ))}
    </ul>
  );
}
