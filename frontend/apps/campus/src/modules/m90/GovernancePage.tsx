import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { MeetingsTab } from "./MeetingsTab";
import { PoliciesTab } from "./PoliciesTab";

export function GovernancePage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("policies");
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions, roleProfiles } = me.data;
  const policyRead = permissions.includes("m90.policy.read");
  const policyManage = permissions.includes("m90.policy.manage");
  const policyAcknowledge = permissions.includes("m90.policy.acknowledge");
  const governanceManage = permissions.includes("m90.governance.manage");
  const governanceRead = governanceManage || permissions.includes("m90.governance.read");
  if (!policyRead && !governanceRead) return <Forbidden />;

  const items = [];
  if (policyRead) {
    items.push({
      value: "policies",
      label: t("m90.tab.policies"),
      content: (
        <PoliciesTab
          online={online}
          canManage={policyManage}
          canAcknowledge={policyAcknowledge}
          canReadBodies={governanceRead}
          profiles={roleProfiles}
        />
      ),
    });
  }
  if (governanceRead) {
    items.push({
      value: "meetings",
      label: t("m90.tab.meetings"),
      content: <MeetingsTab online={online} canManage={governanceManage} />,
    });
  }

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m90.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m90.page.intro")}</p>
      </header>
      {!online && (
        <div role="status" className="text-body-sm text-text-secondary">
          <p>{t("m90.page.offline")}</p>
          {(policyManage || governanceManage) && <p id="m90-offline">{t("m90.action.offline")}</p>}
        </div>
      )}
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m90.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={items.some((item) => item.value === tab) ? tab : items[0]?.value}
        onValueChange={setTab}
        items={items}
      />
    </div>
  );
}

export default GovernancePage;
