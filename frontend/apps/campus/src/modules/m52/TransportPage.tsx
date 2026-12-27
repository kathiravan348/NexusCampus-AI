import { ModuleFigures } from "../../app/ModuleFigures";
import { PickupChanges } from "../m52/PickupChanges";
import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { LearnerNamesProvider } from "../m61/usePatientName";
import { AssignmentsTab, StopAssignmentsList } from "./AssignmentsTab";
import { FamilyMessages } from "./FamilyMessages";
import { LeaderRoster } from "./LeaderRoster";
import { LiveMap } from "./LiveMap";
import { DispatchInbox } from "./CrewChecklist";
import { BusRoster } from "./BusRoster";
import { PhoneSharing } from "./PhoneSharing";
import { RoutesTab } from "./RoutesTab";
import { SuggestionsTab } from "./SuggestionsTab";
import { TripsTab } from "./TripsTab";
import { VehiclesTab } from "./VehiclesTab";

/**
 * M52 Transport (NEX-525): read-only screens (D192 rules 1, 4 and 8, D197).
 * Only the selected tab mounts so trips, vehicles, assignments and suggestions load only when opened.
 * Writes, offline boarding scans (L3), delay alerts and suggestion decisions come with NEX-582 / NEX-583.
 */
export function TransportPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("");
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const canRead = permissions.includes("m52.transport.read");
  const canManage = permissions.includes("m52.transport.manage");
  const isCrew = canManage || permissions.includes("m52.boarding.record");
  const duty = permissions.includes("m52.attendance.take");
  const leader =
    permissions.includes("m52.leader.mark") &&
    me.data.roleProfiles.some((p) => p.kind === "learner" && p.status === "active");
  const dutyView = (
    <div className="space-y-4">
      <PhoneSharing />
      <BusRoster />
    </div>
  );
  if (!canRead) return leader ? <LeaderRoster /> : duty ? dutyView : <Forbidden />;

  const canReadLearners = permissions.includes("m13.learner.read");
  const items = [
    {
      value: "routes",
      label: t("m52.tab.routes"),
      content: <RoutesTab canManage={canManage} />,
    },
    {
      value: "trips",
      label: t("m52.tab.trips"),
      content: <TripsTab />,
    },
    { value: "live", label: t("m52.live.title"), content: <LiveMap /> },
  ];
  if (leader)
    items.push({ value: "leader", label: t("m52.leader.title"), content: <LeaderRoster /> });
  if (duty) items.push({ value: "duty", label: t("m52.duty.mine"), content: dutyView });
  if (me.data.roleProfiles.some((p) => p.kind === "guardian" && p.status === "active"))
    items.push({ value: "messages", label: t("m52.family.title"), content: <FamilyMessages /> });
  if (!isCrew) {
    const family = !me.data.roleProfiles.some((p) => p.kind === "staff" && p.status === "active");
    // Families look for their own stop first, not through every route of the school.
    items.splice(family ? 0 : items.length, 0, {
      value: "my-stops",
      label: t("m52.tab.myChildrenStops"),
      content: <StopAssignmentsList headingKey="m52.tab.myChildrenStops" />,
    });
  }
  items.push({
    value: "vehicles",
    label: t("m52.tab.vehicles"),
    content: <VehiclesTab canManage={canManage} />,
  });
  if (canManage) {
    items.push({
      value: "pickups",
      label: t("m52.pickup.title"),
      content: <PickupChanges desk="school" />,
    });
    items.push({ value: "dispatch", label: t("m52.crew.inbox"), content: <DispatchInbox /> });
    items.push(
      {
        value: "assignments",
        label: t("m52.tab.assignments"),
        content: <AssignmentsTab />,
      },
      {
        value: "suggestions",
        label: t("m52.tab.suggestions"),
        content: <SuggestionsTab />,
      },
    );
  }

  const tabs = (
    <Tabs
      key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
      ariaLabel={t("m52.nav.title")}
      className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
      dir={getDirection(locale)}
      value={items.some((item) => item.value === tab) ? tab : items[0]?.value}
      onValueChange={setTab}
      items={items}
    />
  );

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m52.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m52.page.intro")}</p>
      </header>
      <ModuleFigures moduleId="M52" />
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m52.page.offline")}
        </p>
      )}
      {canReadLearners ? <LearnerNamesProvider>{tabs}</LearnerNamesProvider> : tabs}
    </div>
  );
}

export default TransportPage;
