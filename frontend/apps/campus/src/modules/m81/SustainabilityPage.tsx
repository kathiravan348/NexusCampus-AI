import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { FactorsTab } from "./FactorsTab";
import { ReportsTab } from "./ReportsTab";
import { UsageTab } from "./UsageTab";

/**
 * M81 sustainability (NEX-682): read only and online only (D247, D258). AI drafts are mounted, and requested, only for
 * people who prepare or approve reports; the server sends everyone else approved reports only.
 */
export function SustainabilityPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const me = useMe();
  const [tab, setTab] = useState("usage");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const edit =
    permissions.includes("m81.sustainability.manage") ||
    permissions.includes("m81.reports.approve");
  if (!edit && !permissions.includes("m81.sustainability.read")) return <Forbidden />;

  const items = [
    { value: "usage", label: t("m81.tab.usage"), content: <UsageTab /> },
    { value: "reports", label: t("m81.tab.reports"), content: <ReportsTab showDrafts={edit} /> },
    { value: "factors", label: t("m81.tab.factors"), content: <FactorsTab /> },
  ];

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m81.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m81.page.intro")}</p>
      </header>
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m81.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={tab}
        onValueChange={setTab}
        items={items}
      />
    </div>
  );
}

export default SustainabilityPage;
