import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { ApiClientsTab } from "./ApiClientsTab";
import { ConnectionsTab } from "./ConnectionsTab";
import { SuggestionsTab } from "./SuggestionsTab";
import { WebhooksTab } from "./WebhooksTab";

/**
 * M75 Integrations hub (NEX-676): read only (D216 rule 4, D241, D252). Each tab exists, and is requested, only with its
 * own right; the API never returns a secret. L0: the route guard handles offline.
 */
export function IntegrationsPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const me = useMe();
  const [tab, setTab] = useState("connections");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const may = (...codes: readonly string[]) => codes.some((code) => permissions.includes(code));
  const items = [
    {
      value: "connections",
      label: t("m75.tab.connections"),
      show: may("m75.integrations.read", "m75.integrations.manage"),
      content: <ConnectionsTab />,
    },
    {
      value: "suggestions",
      label: t("m75.tab.suggestions"),
      show: may("m75.integrations.manage"),
      content: <SuggestionsTab />,
    },
    {
      value: "apiClients",
      label: t("m75.tab.apiClients"),
      show: may("m75.apiclients.manage"),
      content: <ApiClientsTab />,
    },
    {
      value: "webhooks",
      label: t("m75.tab.webhooks"),
      show: may("m75.webhooks.manage"),
      content: <WebhooksTab />,
    },
  ]
    .filter((item) => item.show)
    .map(({ value, label, content }) => ({ value, label, content }));
  if (items.length === 0) return <Forbidden />;

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m75.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m75.page.intro")}</p>
      </header>
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m75.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={items.some((item) => item.value === tab) ? tab : items[0]?.value}
        onValueChange={setTab}
        items={items}
      />
    </div>
  );
}

export default IntegrationsPage;
