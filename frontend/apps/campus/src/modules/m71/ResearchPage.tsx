import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { dayIn } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { EthicsTab } from "./EthicsTab";
import { ProjectsTab } from "./ProjectsTab";

export function ResearchPage() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("projects");
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions, roleProfiles } = me.data;
  const canManage = permissions.includes("m71.research.manage");
  const canRead = canManage || permissions.includes("m71.research.read");
  const canDecide = permissions.includes("m71.ethics.decide");
  if (!canRead && !canDecide) return <Forbidden />;
  const today = dayIn(timeZone, new Date());
  const canRecordDecision =
    canDecide &&
    !me.isError &&
    roleProfiles.some(
      (profile) =>
        profile.kind === "staff" &&
        profile.status === "active" &&
        profile.effectiveFrom <= today &&
        (profile.effectiveTo === null || profile.effectiveTo >= today),
    );

  const ownStaffIds = new Set(
    roleProfiles.filter(({ kind }) => kind === "staff").map(({ id }) => id),
  );
  const items = [];
  if (canRead) {
    items.push({
      value: "projects",
      label: t("m71.tab.projects"),
      content: <ProjectsTab online={online} canManage={canManage} />,
    });
  }
  if (canManage || canDecide) {
    items.push({
      value: "ethics",
      label: t("m71.tab.ethics"),
      content: (
        <EthicsTab
          online={online}
          canManage={canManage}
          canDecide={canRecordDecision}
          ownStaffIds={ownStaffIds}
        />
      ),
    });
  }

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m71.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m71.page.intro")}</p>
      </header>
      {!online && (
        <div role="status" className="text-body-sm text-text-secondary">
          <p>{t("m71.page.offline")}</p>
          {(canManage || canDecide) && <p id="m71-offline">{t("m71.action.offline")}</p>}
        </div>
      )}
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m71.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={items.some((item) => item.value === tab) ? tab : items[0]?.value}
        onValueChange={setTab}
        items={items}
      />
    </div>
  );
}

export default ResearchPage;
