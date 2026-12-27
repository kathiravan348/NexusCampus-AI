import { getDirection, useText } from "@nexus/i18n";
import { useMe, useStaffAttendanceDays } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { ModuleFigures } from "../../app/ModuleFigures";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { AttendanceTab } from "./AttendanceTab";
import { LeaveTab } from "./LeaveTab";
import { StaffPicker, TimeQueryState } from "./StaffPicker";

/** The page of days that the attendance tab opens with; its age is the age of the screen. */
const FIRST_PAGE = { page: 1, pageSize: 25 };

/**
 * Staff attendance & leave (M49, L1 cached reads only): current shift, attendance days, clock
 * events, leave balances and leave requests.
 */
export function StaffTimePage() {
  const t = useText();
  const { locale } = useRuntime();
  const me = useMe();
  const [tab, setTab] = useState("attendance");
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);

  const permissions = me.data?.permissions ?? [];
  const canRequestLeave = permissions.includes("m49.leave.request");
  const canManagePolicy = permissions.includes("m49.policy.manage");
  const canApproveLeave = permissions.includes("m49.leave.approve");
  // Approvers without m49.policy.manage may read others' leave only (D164); the picker then
  // switches to the Leave tab and hides Attendance so it never shows the viewer's own rows
  // under another staff member's name.
  const canPickStaff = canManagePolicy || (canApproveLeave && canRequestLeave);
  const ownStaffProfileId =
    me.data?.roleProfiles.find(
      (profile) => profile.kind === "staff" && profile.personId === me.data.person.id,
    )?.id ?? null;
  const attendanceStaffId = (canManagePolicy ? selectedStaffId : null) ?? ownStaffProfileId;
  const leaveStaffId = (canPickStaff ? selectedStaffId : null) ?? ownStaffProfileId;
  const attendanceDays = useStaffAttendanceDays(attendanceStaffId, FIRST_PAGE);

  if (!me.data || readFailed(me)) return <TimeQueryState query={me} />;

  const attendanceHidden = !canManagePolicy && selectedStaffId !== null;
  const activeTab = attendanceHidden
    ? "leave"
    : tab === "leave" && !canRequestLeave
      ? "attendance"
      : tab;

  return (
    <div className="min-w-0 space-y-4">
      <header className="min-w-0 space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m49.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m49.page.intro")}</p>
        <LastSynced updatedAt={attendanceDays.dataUpdatedAt} />
      </header>
      <ModuleFigures moduleId="M49" />
      {canPickStaff && (
        <StaffPicker
          value={selectedStaffId}
          onChange={setSelectedStaffId}
          ownStaffProfileId={ownStaffProfileId}
          canReadAllLeave={canRequestLeave && canPickStaff}
        />
      )}
      <Tabs
        ariaLabel={t("m49.page.tabs")}
        dir={getDirection(locale)}
        value={activeTab}
        onValueChange={setTab}
        items={[
          ...(attendanceHidden
            ? []
            : [
                {
                  value: "attendance",
                  label: t("m49.tab.attendance"),
                  content: (
                    <AttendanceTab
                      key={attendanceStaffId}
                      staffProfileId={attendanceStaffId}
                      ownStaffProfileId={ownStaffProfileId}
                    />
                  ),
                },
              ]),
          ...(canRequestLeave
            ? [
                {
                  value: "leave",
                  label: t("m49.tab.leave"),
                  content: (
                    <LeaveTab
                      key={leaveStaffId}
                      staffProfileId={leaveStaffId}
                      ownStaffProfileId={ownStaffProfileId}
                      decides={canApproveLeave && selectedStaffId === null}
                    />
                  ),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}

export default StaffTimePage;
