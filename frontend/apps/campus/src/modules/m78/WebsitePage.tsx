import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { DraftsTab } from "./DraftsTab";
import { SitesTab } from "./SitesTab";

const EDIT = ["m78.website.manage", "m78.pages.publish"] as const;

/**
 * M78 Website builder (NEX-678, NEX-768; D243, D254, D273). The API sends unpublished pages only to people who edit or
 * publish; the AI drafts tab exists, and is requested, only for them. L0: the route guard handles offline.
 */
export function WebsitePage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const me = useMe();
  const [tab, setTab] = useState("sites");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const edits = EDIT.some((code) => permissions.includes(code));
  if (!edits && !permissions.includes("m78.website.read")) return <Forbidden />;

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m78.nav.title")}</h1>
        <p className="text-body text-text-secondary">
          {t(edits ? "m78.page.intro" : "m78.page.introReader")}
        </p>
      </header>
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m78.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={edits ? tab : "sites"}
        onValueChange={setTab}
        items={[
          { value: "sites", label: t("m78.tab.sites"), content: <SitesTab /> },
          ...(edits
            ? [{ value: "drafts", label: t("m78.tab.drafts"), content: <DraftsTab /> }]
            : []),
        ]}
      />
    </div>
  );
}

export default WebsitePage;
