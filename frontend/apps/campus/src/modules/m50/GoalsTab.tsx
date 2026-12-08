import { useText, type MessageKey } from "@nexus/i18n";
import { useAppraisalCycles, useStaffGoals } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { useM50Permission } from "./actionError";
import { AddGoal, GoalActions } from "./GoalActions";

export function GoalsTab({ employmentId }: { readonly employmentId: string | null }) {
  const t = useText();
  const date = useCalendarDate();
  const goals = useStaffGoals(employmentId);
  const cycles = useAppraisalCycles();
  const manager = useM50Permission("m50.appraisal.manage");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  if (!goals.data || readFailed(goals)) return <TimeQueryState query={goals} />;

  const availableCycles = readFailed(cycles) ? [] : (cycles.data?.items ?? []);
  const cycleNames = new Map(availableCycles.map((cycle) => [cycle.id, cycle.name]));
  return (
    <div className="space-y-3">
      {(!manager || employmentId !== null) && (
        <AddGoal
          employmentId={employmentId}
          goals={goals.data.items}
          cycles={availableCycles}
          onNotice={setNotice}
        />
      )}
      <div role="status" aria-live="polite" className="text-body-sm text-success-text">
        {notice && t(notice)}
      </div>
      {goals.data.items.length === 0 ? (
        <EmptyState title={t("m50.goals.empty")} />
      ) : (
        <ul aria-label={t("m50.tab.goals")} className="space-y-3">
          {goals.data.items.map((goal) => {
            const cycle = goal.appraisalCycleId ? cycleNames.get(goal.appraisalCycleId) : undefined;
            return (
              <li
                key={goal.id}
                tabIndex={manager ? -1 : undefined}
                className="space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="break-words font-semibold text-text-primary">{goal.title}</h2>
                  <Badge>{t(`m50.goals.status.${camel(goal.status)}`)}</Badge>
                </div>
                {goal.dueOn && (
                  <p className="text-body-sm text-text-secondary">
                    {t("m50.goals.due", { date: date(goal.dueOn) })}
                  </p>
                )}
                {cycle && (
                  <p className="break-words text-body-sm text-text-secondary">
                    {t("m50.goals.cycle", { name: cycle })}
                  </p>
                )}
                {manager && <GoalActions goal={goal} onNotice={setNotice} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
