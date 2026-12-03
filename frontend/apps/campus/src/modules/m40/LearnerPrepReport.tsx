import { formatDate, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useOutcomes, useParentReports, useTestSeries, useWeakTopicPlans } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LearnerPicker, LoadState, readFailed } from "../m35/MasteryList";
import { useCalendarDate } from "../m38/SupportPlanList";
import { useCanAnswer } from "./DoubtList";
import { PlanShareButton } from "./PlanShareButton";

const card = "space-y-2 rounded-md border border-border-default p-3";

/** One learner's AI weak-topic plans (a teacher shares them, A-4) and parent reports. */
export function LearnerPrepReport() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const day = useCalendarDate();
  const plans = useWeakTopicPlans();
  const reports = useParentReports();
  const series = useTestSeries();
  const outcomes = useOutcomes();
  const canShare = useCanAnswer();

  if (readFailed(plans) || readFailed(reports))
    return (
      <LoadState
        retry={() => {
          void plans.refetch();
          void reports.refetch();
        }}
      />
    );
  if (!plans.data || !reports.data) return <LoadState />;
  const ids = [
    ...new Set([...plans.data.items, ...reports.data.items].map((row) => row.learnerId)),
  ];
  if (ids.length === 0) return <EmptyState title={t("m40.learners.empty")} />;
  const seriesName = (id: string) =>
    series.data?.items.find((row) => row.id === id)?.name ?? t("m40.learners.unknownSeries");
  const percent = (bps: number) =>
    t("m40.learners.percent", {
      percent: formatNumber(bps / 100, safe, { maximumFractionDigits: 2 }),
    });

  return (
    <LearnerPicker ids={ids}>
      {(learnerId) => (
        <div className="space-y-6">
          <section className="space-y-2">
            <h2 className="text-section-title font-semibold">{t("m40.plans.title")}</h2>
            {plans.data.items
              .filter((plan) => plan.learnerId === learnerId)
              .map((plan) => (
                <article key={plan.id} className={card}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="info">{t("m40.plans.ai")}</Badge>
                    <span className="font-semibold">{seriesName(plan.seriesId)}</span>
                  </div>
                  <p className="text-body-sm text-text-secondary">
                    {plan.sharedAt
                      ? t("m40.plans.shared", {
                          date: formatDate(plan.sharedAt, { locale: safe, timeZone }),
                        })
                      : t("m40.plans.draft")}
                  </p>
                  <ul className="space-y-2">
                    {plan.topics.map((topic) => {
                      const outcome = outcomes.data?.items.find((o) => o.id === topic.outcomeId);
                      return (
                        <li key={topic.outcomeId} className="break-words">
                          <p className="font-semibold">
                            {outcome
                              ? `${outcome.code} — ${outcome.statement}`
                              : t("m40.plans.unknownOutcome")}
                          </p>
                          <p>{topic.reason}</p>
                          <p className="text-body-sm text-text-secondary">
                            {t("m40.plans.items", { count: topic.suggestedItemCount })}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                  {canShare && plan.status === "draft" && <PlanShareButton planId={plan.id} />}
                </article>
              ))}
            {!plans.data.items.some((plan) => plan.learnerId === learnerId) && (
              <p>{t("m40.plans.empty")}</p>
            )}
          </section>
          <section className="space-y-2">
            <h2 className="text-section-title font-semibold">{t("m40.reports.title")}</h2>
            {reports.data.items
              .filter((report) => report.learnerId === learnerId)
              .map((report) => (
                <article key={report.id} className={card}>
                  <p className="font-semibold">
                    {t("m40.reports.period", {
                      start: day(report.periodStart),
                      end: day(report.periodEnd),
                      series: seriesName(report.seriesId),
                    })}
                  </p>
                  <p>{t("m40.reports.tests", { count: report.testsTaken })}</p>
                  {report.averagePercentileBps !== null && (
                    <p>
                      {t("m40.reports.percentile", {
                        percentile: formatNumber(report.averagePercentileBps / 100, safe, {
                          maximumFractionDigits: 2,
                        }),
                      })}
                    </p>
                  )}
                  {report.attendanceBps !== null && (
                    <p>{t("m40.reports.attendance", { percent: percent(report.attendanceBps) })}</p>
                  )}
                  {report.teacherComment && (
                    <p className="whitespace-pre-wrap break-words">{report.teacherComment}</p>
                  )}
                  <Badge tone={report.sentAt ? "success" : "neutral"}>
                    {report.sentAt
                      ? t("m40.reports.sent", {
                          date: formatDate(report.sentAt, { locale: safe, timeZone }),
                        })
                      : t("m40.reports.draft")}
                  </Badge>
                </article>
              ))}
            {!reports.data.items.some((report) => report.learnerId === learnerId) && (
              <p>{t("m40.reports.empty")}</p>
            )}
          </section>
        </div>
      )}
    </LearnerPicker>
  );
}
