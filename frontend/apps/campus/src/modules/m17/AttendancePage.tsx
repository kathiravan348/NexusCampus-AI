import { useText } from "@nexus/i18n";
import {
  ApiRequestError,
  useAttendanceSessions,
  useMe,
  useSaveAttendanceMark,
} from "@nexus/services";
import { EmptyState } from "@nexus/ui-core";
import { useEffect } from "react";
import { useSearchParams } from "react-router";
import { ClassField, useClassChoices } from "../../app/ClassField";
import { useMyClass } from "../../app/useMyClass";
import { ModuleFigures } from "../../app/ModuleFigures";
import { LastSynced } from "../../app/LastSynced";
import { Forbidden } from "../../pages/Forbidden";
import { AttendancePapers } from "./AttendancePapers";
import { LeaveDecisions } from "./LeaveDecisions";
import { RollCall } from "./RollCall";
import { SessionSetup } from "./SessionSetup";
import { SessionList } from "./SessionList";

export function AttendancePage() {
  const t = useText();
  const [params, setParams] = useSearchParams();
  const me = useMe();
  const groupParam = params.get("group");
  // Without a class nothing is shown: the roll calls of all classes would be tens of thousands.
  const sessions = useAttendanceSessions(
    groupParam,
    groupParam !== null || params.get("session") !== null,
  );
  const selected = sessions.data?.items.find((row) => row.id === params.get("session"));
  const groupId = groupParam ?? selected?.classGroupId ?? "";
  const choices = useClassChoices(groupId);
  const myClass = useMyClass(choices.rows);
  const nothingAsked = groupParam === null && params.get("session") === null;
  // A class teacher starts with their own class: the roll call is one step nearer.
  useEffect(() => {
    if (nothingAsked && myClass) setParams({ group: myClass }, { replace: true });
  }, [nothingAsked, myClass, setParams]);
  const writer = useSaveAttendanceMark(selected?.id ?? null);

  if (
    [sessions.error, choices.error, me.error].some(
      (e) => e instanceof ApiRequestError && e.status === 403,
    )
  ) {
    return <Forbidden />;
  }
  const failed = (sessions.isError && !sessions.data) || choices.failed || (me.isError && !me.data);
  return (
    <div className="min-w-0 space-y-6">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m17.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m17.page.intro")}</p>
        <LastSynced updatedAt={sessions.dataUpdatedAt} />
      </header>
      <ModuleFigures moduleId="M17" />
      {me.data?.permissions.includes("m17.leave.decide") && <LeaveDecisions />}
      {failed ? (
        <EmptyState tone="error" title={t("common.error")} />
      ) : choices.loading || (sessions.isLoading && !sessions.data) || !me.data ? (
        <p role="status">{t("common.loading")}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <ClassField
              choices={choices}
              className="min-h-11"
              containerClassName="w-full sm:flex-1"
              label={t("m17.page.classGroup")}
              placeholder={t("common.selectOption")}
              value={groupId}
              onChange={(id) => setParams(id ? { group: id } : {})}
            />
          </div>
          {groupId && me.data.permissions.includes("m17.attendance.mark") && (
            <SessionSetup
              key={groupId}
              group={groupId}
              session={selected}
              blocked={writer.hasUnsyncedMarks}
              manage={me.data.permissions.includes("m16.timetable.manage")}
              select={(id) => setParams({ group: groupId, session: id })}
            />
          )}
          {groupId && (
            <SessionList
              sessions={(sessions.data?.items ?? []).filter((row) => row.classGroupId === groupId)}
              selectedId={selected?.id ?? null}
              onSelect={(id) => setParams({ group: groupId, session: id })}
            />
          )}
          {selected && (
            <RollCall
              key={selected.id}
              session={selected}
              canMark={me.data.permissions.includes("m17.attendance.mark")}
              writer={writer}
            />
          )}
          {groupId && me.data.permissions.includes("m13.learner.read") && (
            <AttendancePapers
              key={"papers-" + groupId}
              group={groupId}
              sessions={(sessions.data?.items ?? []).filter((row) => row.classGroupId === groupId)}
            />
          )}
        </>
      )}
    </div>
  );
}

export default AttendancePage;
