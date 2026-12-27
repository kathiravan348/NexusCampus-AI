import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useOnboardingTasks } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { OnboardingTaskDone } from "./OnboardingTaskDone";
import { HrQueryState, useHrStaffName } from "./StaffList";

/** The checklist of a new staff member's first weeks. */
export function StaffOnboardingTasks({
  staffEmploymentId,
  onNotice,
}: {
  readonly staffEmploymentId: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const dateTime = (instant: string) => formatDateTime(instant, { locale: safe, timeZone });
  const staffName = useHrStaffName();
  const tasks = useOnboardingTasks(staffEmploymentId);

  if (!tasks.data || readFailed(tasks)) return <HrQueryState query={tasks} />;

  return (
    <div className="mt-3 space-y-2 border-t border-border-default pt-3">
      <h4 className="text-body-sm font-semibold text-text-primary">{t("m47.onboarding.title")}</h4>
      {tasks.data.items.length === 0 ? (
        <EmptyState title={t("m47.onboarding.empty")} />
      ) : (
        <ul aria-label={t("m47.onboarding.label")} className="space-y-2">
          {tasks.data.items.map((task) => {
            const titleId = `m47-task-${task.id}`;
            return (
              <li
                key={task.id}
                className="flex flex-col gap-3 rounded-md border border-border-default bg-bg-ground p-3 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span id={titleId} className="break-words font-medium text-text-primary">
                      {task.title}
                    </span>
                    <Badge tone="neutral">{t(`m47.taskKind.${camel(task.kind)}`)}</Badge>
                    <Badge tone={task.doneAt ? "success" : "warning"}>
                      {t(task.doneAt ? "m47.onboarding.done" : "m47.onboarding.pending")}
                    </Badge>
                  </div>
                  {(task.dueOn || task.ownerStaffProfileId) && (
                    <p className="text-body-sm text-text-secondary">
                      {task.dueOn && t("m47.onboarding.due", { date: calendarDate(task.dueOn) })}
                      {task.dueOn && task.ownerStaffProfileId && " · "}
                      {task.ownerStaffProfileId &&
                        t("m47.onboarding.owner", { name: staffName(task.ownerStaffProfileId) })}
                    </p>
                  )}
                  {task.doneAt && task.doneByStaffProfileId && (
                    <p className="text-body-sm text-text-secondary">
                      {t("m47.onboarding.doneBy", {
                        name: staffName(task.doneByStaffProfileId),
                        date: dateTime(task.doneAt),
                      })}
                    </p>
                  )}
                </div>
                <OnboardingTaskDone
                  taskId={task.id}
                  doneAt={task.doneAt}
                  describedBy={titleId}
                  onNotice={onNotice}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
