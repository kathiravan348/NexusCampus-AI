import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { CatalogueTab } from "./CatalogueTab";
import { FiguresTab } from "./FiguresTab";
import { FranchiseTab } from "./FranchiseTab";
import { SettingsTab } from "./SettingsTab";

/**
 * M73 Group & franchise console (NEX-673, NEX-763, NEX-773, NEX-774; D216 rules 1 and 2, D259). A tab exists only for someone with
 * its right, so franchise money is never requested without `m73.franchise.manage`. L0: the route guard handles offline.
 */
export function GroupConsolePage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const me = useMe();
  const [tab, setTab] = useState("figures");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const may = (...codes: readonly string[]) => codes.some((code) => permissions.includes(code));
  const items = [
    {
      value: "figures",
      label: t("m73.tab.figures"),
      show: may("m73.group.read"),
      content: <FiguresTab canDecide={may("m73.comparison.decide")} />,
    },
    {
      value: "catalogue",
      label: t("m73.tab.catalogue"),
      show: may("m73.group.read", "m73.catalogue.manage"),
      content: <CatalogueTab canManage={may("m73.catalogue.manage")} />,
    },
    {
      value: "settings",
      label: t("m73.tab.settings"),
      show: may("m73.group.read", "m73.settings.manage"),
      content: <SettingsTab canManage={may("m73.settings.manage")} />,
    },
    {
      value: "franchise",
      label: t("m73.tab.franchise"),
      show: may("m73.franchise.manage"),
      content: <FranchiseTab />,
    },
  ]
    .filter((item) => item.show)
    .map(({ value, label, content }) => ({ value, label, content }));
  if (items.length === 0) return <Forbidden />;

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m73.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m73.page.intro")}</p>
      </header>
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m73.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={items.some((item) => item.value === tab) ? tab : items[0]?.value}
        onValueChange={setTab}
        items={items}
      />
    </div>
  );
}

export default GroupConsolePage;
