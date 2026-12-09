import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { accessDenied } from "./actionError";
import { FrameworksTab } from "./FrameworksTab";
import { ReportsTab } from "./ReportsTab";

export function AccreditationPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("frameworks");
  if (accessDenied(me.error)) return <Forbidden />;
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const canManage = permissions.includes("m72.accreditation.manage");
  if (!canManage && !permissions.includes("m72.accreditation.read")) {
    return <Forbidden />;
  }

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m72.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m72.page.intro")}</p>
      </header>
      {!online && (
        <div role="status" className="text-body-sm text-text-secondary">
          <p>{t("m72.page.offline")}</p>
          {canManage && <p id="m72-offline">{t("m72.action.offline")}</p>}
        </div>
      )}
      <Tabs
        key={`${scope?.tenantId}:${scope?.userId}:${canManage}`}
        dir={getDirection(locale)}
        ariaLabel={t("m72.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        value={tab}
        onValueChange={setTab}
        items={[
          {
            value: "frameworks",
            label: t("m72.tab.frameworks"),
            content: <FrameworksTab online={online} canManage={canManage} />,
          },
          {
            value: "reports",
            label: t("m72.tab.reports"),
            content: <ReportsTab online={online} canManage={canManage} />,
          },
        ]}
      />
    </div>
  );
}

export default AccreditationPage;
