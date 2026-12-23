import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { DashboardsTab } from "./DashboardsTab";
import { DraftsTab } from "./DraftsTab";
import { ReportsTab } from "./ReportsTab";
import { RunsTab } from "./RunsTab";
import { SchedulesTab } from "./SchedulesTab";

/**
 * M74 Reports & dashboards (NEX-674, NEX-764, NEX-775; D216 rule 3, D239, D263). The API returns only what the viewer's own
 * rights allow; schedules and AI drafts are requested only by someone with their right. L0: the route guard handles offline.
 */
export function ReportsPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const me = useMe();
  const [tab, setTab] = useState("reports");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  if (!permissions.includes("m74.reports.read")) return <Forbidden />;
  const items = [
    { value: "reports", label: t("m74.tab.reports"), content: <ReportsTab /> },
    { value: "dashboards", label: t("m74.tab.dashboards"), content: <DashboardsTab /> },
    { value: "runs", label: t("m74.tab.runs"), content: <RunsTab /> },
    ...(permissions.includes("m74.schedules.manage")
      ? [{ value: "schedules", label: t("m74.tab.schedules"), content: <SchedulesTab /> }]
      : []),
    ...(permissions.includes("m74.reports.manage")
      ? [{ value: "drafts", label: t("m74.tab.drafts"), content: <DraftsTab /> }]
      : []),
  ];

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m74.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m74.page.intro")}</p>
      </header>
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m74.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={items.some((item) => item.value === tab) ? tab : "reports"}
        onValueChange={setTab}
        items={items}
      />
    </div>
  );
}

export default ReportsPage;
