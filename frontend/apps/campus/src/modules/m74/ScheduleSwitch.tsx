import type { ReportSchedule } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSetReportScheduleStatus } from "@nexus/services";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** Pauses or resumes one schedule. Mounted only with `m74.schedules.manage`. */
export function ScheduleSwitch({ row }: { readonly row: ReportSchedule }) {
  const t = useText();
  const action = useOnlineAction();
  const change = useSetReportScheduleStatus();
  const { active } = row;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t(active ? "m74.schedule.pause" : "m74.schedule.resume")}
        title={t(active ? "m74.schedule.pauseTitle" : "m74.schedule.resumeTitle")}
        description={t(active ? "m74.schedule.pauseBody" : "m74.schedule.resumeBody")}
        onConfirm={() =>
          action.run(
            () => change.mutateAsync({ id: row.id, input: { active: !active } }),
            active ? "m74.schedule.pausedDone" : "m74.schedule.resumedDone",
          )
        }
      />
      <ActionResult action={action} />
    </div>
  );
}
