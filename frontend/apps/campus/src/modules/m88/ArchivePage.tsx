import { getDirection, useText } from "@nexus/i18n";
import { useMe } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { ArchiveTab } from "./ArchiveTab";
import { ReturnsTab } from "./ReturnsTab";

export function ArchivePage() {
  const t = useText();
  const { locale } = useRuntime();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("returns");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const canManageReturns = permissions.includes("m88.return.manage");
  const canManageArchive = permissions.includes("m88.archive.manage");
  const canReadArchive = canManageArchive || permissions.includes("m88.archive.read");
  if (!canManageReturns && !canReadArchive) return <Forbidden />;

  const items = [
    ...(canManageReturns
      ? [{ value: "returns", label: t("m88.tab.returns"), content: <ReturnsTab online={online} /> }]
      : []),
    ...(canReadArchive
      ? [
          {
            value: "archive",
            label: t("m88.tab.archive"),
            content: <ArchiveTab online={online} canManage={canManageArchive} />,
          },
        ]
      : []),
  ];

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m88.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m88.page.intro")}</p>
      </header>
      {!online && (
        <div role="status" className="text-body-sm text-text-secondary">
          <p>{t("m88.page.offline")}</p>
          {(canManageReturns || canManageArchive) && (
            <p id="m88-offline">{t("m88.action.offline")}</p>
          )}
        </div>
      )}
      <Tabs
        ariaLabel={t("m88.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={items.some((item) => item.value === tab) ? tab : items[0]?.value}
        onValueChange={setTab}
        items={items}
      />
    </div>
  );
}

export default ArchivePage;
