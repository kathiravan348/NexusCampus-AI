import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { CatalogueTab } from "./CatalogueTab";
import { InstallsTab } from "./InstallsTab";

const DECIDE = ["m76.extensions.install", "m76.extensions.approve"] as const;

/**
 * M76 Marketplace (NEX-677): read only (D242, D253). Installs and reviews name staff and hold notes, so that tab exists,
 * and is requested, only with an install or approve right. L0: the route guard handles offline.
 */
export function MarketplacePage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const me = useMe();
  const [tab, setTab] = useState("catalogue");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const decides = DECIDE.some((code) => permissions.includes(code));
  if (!decides && !permissions.includes("m76.marketplace.read")) return <Forbidden />;

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m76.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m76.page.intro")}</p>
      </header>
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m76.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={decides ? tab : "catalogue"}
        onValueChange={setTab}
        items={[
          { value: "catalogue", label: t("m76.tab.catalogue"), content: <CatalogueTab /> },
          ...(decides
            ? [{ value: "installs", label: t("m76.tab.installs"), content: <InstallsTab /> }]
            : []),
        ]}
      />
    </div>
  );
}

export default MarketplacePage;
