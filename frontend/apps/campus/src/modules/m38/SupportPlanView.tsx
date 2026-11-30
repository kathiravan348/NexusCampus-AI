import type { SupportPlan } from "@nexus/contracts";
import { getDirection, useText } from "@nexus/i18n";
import {
  useSupportPlanAccommodations,
  useSupportPlanGoals,
  useSupportPlanProgress,
  useSupportPlanSessions,
} from "@nexus/services";
import { Badge, Button, EmptyState, Tabs } from "@nexus/ui-core";
import type { ReactNode } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "./SupportPlanList";
import { SupportRecordForms } from "./SupportRecordForms";

type Query<T> = {
  data: { items: T[] } | undefined;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
};

const card = "space-y-1 rounded-lg border border-border-default bg-bg-surface p-4";

export function SupportPlanView({
  plan,
  learnerName,
  canRecord,
}: {
  plan: SupportPlan;
  learnerName: string;
  canRecord: boolean;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const date = useCalendarDate();
  const goals = useSupportPlanGoals(plan.id);
  const accommodations = useSupportPlanAccommodations(plan.id);
  const sessions = useSupportPlanSessions(plan.id);
  const progress = useSupportPlanProgress(plan.id);
  const goalItems = goals.data?.items ?? [];
  const statement = (goalId: string | null) =>
    goalItems.find((g) => g.id === goalId)?.statement ?? t("m38.session.noGoal");
  const record = canRecord && plan.status === "active";
  const activeGoals = goalItems.filter((g) => g.status === "active");

  function panel<T>(query: Query<T>, empty: string, row: (item: T) => ReactNode, form?: ReactNode) {
    const body = readFailed(query) ? (
      <EmptyState
        tone="error"
        title={t("m38.plan.loadError")}
        action={<Button onClick={() => void query.refetch()}>{t("common.retry")}</Button>}
      />
    ) : !query.data ? (
      <p role="status">{t("common.loading")}</p>
    ) : query.data.items.length === 0 ? (
      <EmptyState title={empty} />
    ) : (
      <ul className="space-y-3">{query.data.items.map(row)}</ul>
    );
    return (
      <div className="space-y-4 pt-4">
        {form}
        {body}
      </div>
    );
  }

  return (
    <section aria-labelledby="m38-plan-heading" className="space-y-4">
      <div className={card}>
        <h2 id="m38-plan-heading" className="text-section-title font-semibold text-text-primary">
          {learnerName}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body-sm text-text-secondary">
            {t(`m38.kind.${camel(plan.kind)}`)}
          </span>
          <Badge tone={plan.status === "active" ? "success" : "neutral"}>
            {t(`m38.status.${camel(plan.status)}`)}
          </Badge>
        </div>
        <p className="text-body-sm text-text-secondary">
          {t("m38.list.dates", { start: date(plan.startOn), review: date(plan.reviewOn) })}
        </p>
        <p className="text-body-sm text-text-secondary">
          {t(`m38.guardian.${camel(plan.guardian)}`)}
        </p>
        <h3 className="pt-2 font-semibold text-text-primary">{t("m38.plan.strengths")}</h3>
        <p className="break-words text-body text-text-primary">{plan.strengths}</p>
        <h3 className="pt-2 font-semibold text-text-primary">{t("m38.plan.needs")}</h3>
        <p className="break-words text-body text-text-primary">{plan.needsSummary}</p>
      </div>
      <Tabs
        ariaLabel={t("m38.plan.tabs")}
        dir={getDirection(locale)}
        items={[
          {
            value: "goals",
            label: t("m38.tab.goals"),
            content: panel(goals, t("m38.goal.empty"), (g) => (
              <li key={g.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-text-primary">
                    {t(`m38.area.${camel(g.area)}`)}
                  </span>
                  <Badge tone="neutral">{t(`m38.goalStatus.${g.status}`)}</Badge>
                  {g.source === "ai_draft" && <Badge tone="warning">{t("m38.goal.aiDraft")}</Badge>}
                </div>
                <p className="break-words text-body text-text-primary">{g.statement}</p>
                <p className="text-body-sm text-text-secondary">
                  {t("m38.goal.measure", { measure: g.measure })}
                </p>
                <p className="text-body-sm text-text-secondary">
                  {t("m38.goal.target", { date: date(g.targetDate) })}
                </p>
                {g.source === "ai_draft" && g.status === "draft" && (
                  <p className="text-body-sm text-warning-text">{t("m38.goal.needsApproval")}</p>
                )}
              </li>
            )),
          },
          {
            value: "accommodations",
            label: t("m38.tab.accommodations"),
            content: panel(accommodations, t("m38.acc.empty"), (a) => (
              <li key={a.id} className={card}>
                <p className="font-semibold text-text-primary">
                  {t(`m38.category.${camel(a.category)}`)}
                </p>
                <p className="text-body-sm text-text-secondary">
                  {t("m38.acc.appliesTo", { scope: t(`m38.applies.${a.appliesTo}`) })}
                </p>
                {a.extraTimePercent !== null && (
                  <p className="text-body-sm text-text-primary">
                    {t("m38.acc.extraTime", { percent: a.extraTimePercent / 100 })}
                  </p>
                )}
                {a.details && (
                  <p className="break-words text-body text-text-primary">{a.details}</p>
                )}
                <p className="text-body-sm text-text-secondary">
                  {t(a.active ? "m38.acc.active" : "m38.acc.inactive")}
                </p>
              </li>
            )),
          },
          {
            value: "sessions",
            label: t("m38.tab.sessions"),
            content: panel(
              sessions,
              t("m38.session.empty"),
              (s) => (
                <li key={s.id} className={card}>
                  <p className="font-semibold text-text-primary">{date(s.date)}</p>
                  <p className="text-body-sm text-text-secondary">
                    {t("m38.session.minutes", { minutes: s.minutes })}
                  </p>
                  <p className="break-words text-body-sm text-text-secondary">
                    {statement(s.goalId)}
                  </p>
                  {s.note && <p className="break-words text-body text-text-primary">{s.note}</p>}
                </li>
              ),
              record && (
                <SupportRecordForms
                  kind="session"
                  planId={plan.id}
                  startOn={plan.startOn}
                  goals={activeGoals}
                />
              ),
            ),
          },
          {
            value: "progress",
            label: t("m38.tab.progress"),
            content: panel(
              progress,
              t("m38.progress.empty"),
              (p) => (
                <li key={p.id} className={card}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-text-primary">{date(p.recordedOn)}</span>
                    <Badge tone="neutral">{t(`m38.rating.${camel(p.rating)}`)}</Badge>
                  </div>
                  <p className="break-words text-body-sm text-text-secondary">
                    {statement(p.goalId)}
                  </p>
                  {p.note && <p className="break-words text-body text-text-primary">{p.note}</p>}
                </li>
              ),
              record && (
                <SupportRecordForms
                  kind="progress"
                  planId={plan.id}
                  startOn={plan.startOn}
                  goals={activeGoals}
                />
              ),
            ),
          },
        ]}
      />
    </section>
  );
}
