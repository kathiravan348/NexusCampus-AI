import type { InterventionStatus } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useInterventions } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { InterventionForm } from "./InterventionForm";

const CLOSED: readonly InterventionStatus[] = ["completed", "cancelled"];

/** The learner's interventions; managers move open ones forward (a completed one records its outcome). */
export function InterventionList({ learnerId, manage }: { learnerId: string; manage: boolean }) {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const date = (value: string) => formatDate(value, { locale: safe });
  const interventions = useInterventions(learnerId);

  return (
    <section aria-labelledby="m46-interventions" className="space-y-3">
      <h2 id="m46-interventions" className="text-section-title font-semibold text-text-primary">
        {t("m46.intervention.title")}
      </h2>
      {readFailed(interventions) ? (
        <EmptyState
          tone="error"
          title={t("m46.intervention.error")}
          action={<Button onClick={() => void interventions.refetch()}>{t("common.retry")}</Button>}
        />
      ) : !interventions.data ? (
        <p role="status">{t("common.loading")}</p>
      ) : interventions.data.items.length === 0 ? (
        <EmptyState title={t("m46.intervention.empty")} />
      ) : (
        <ul className="space-y-3">
          {interventions.data.items.map((row) => (
            <li
              key={row.id}
              className="space-y-1 rounded-lg border border-border-default bg-bg-surface p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="break-words font-semibold text-text-primary">{row.title}</span>
                <Badge tone="neutral">{t(`m46.interventionStatus.${camel(row.status)}`)}</Badge>
              </div>
              <p className="text-body-sm text-text-secondary">{t(`m46.kind.${camel(row.kind)}`)}</p>
              <p className="text-body-sm text-text-secondary">
                {row.reviewOn
                  ? t("m46.intervention.datesReview", {
                      start: date(row.startOn),
                      review: date(row.reviewOn),
                    })
                  : t("m46.intervention.dates", { start: date(row.startOn) })}
              </p>
              {row.plan && <p className="break-words text-body text-text-primary">{row.plan}</p>}
              {row.outcome && (
                <p className="break-words text-body text-text-primary">
                  {t("m46.intervention.outcomeValue", { outcome: row.outcome })}
                </p>
              )}
              {manage && !CLOSED.includes(row.status) && <InterventionForm intervention={row} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
