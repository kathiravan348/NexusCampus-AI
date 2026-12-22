import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { AppsTab } from "./AppsTab";
import { ListingsTab } from "./ListingsTab";
import { SigningKeysTab } from "./SigningKeysTab";

const SIGN = ["m77.apps.manage", "m77.releases.submit"] as const;

/**
 * M77 White-label apps (NEX-679): read only (D244, D255). The signing key tab exists, and is requested, only with the
 * manage or submit right; the API never returns key material. L0: the route guard handles offline.
 */
export function MobileAppsPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const me = useMe();
  const [tab, setTab] = useState("apps");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const signs = SIGN.some((code) => permissions.includes(code));
  if (!signs && !permissions.includes("m77.apps.read")) return <Forbidden />;

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m77.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m77.page.intro")}</p>
      </header>
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m77.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={!signs && tab === "keys" ? "apps" : tab}
        onValueChange={setTab}
        items={[
          { value: "apps", label: t("m77.tab.apps"), content: <AppsTab /> },
          { value: "listings", label: t("m77.tab.listings"), content: <ListingsTab /> },
          ...(signs
            ? [{ value: "keys", label: t("m77.tab.keys"), content: <SigningKeysTab /> }]
            : []),
        ]}
      />
    </div>
  );
}

export default MobileAppsPage;
