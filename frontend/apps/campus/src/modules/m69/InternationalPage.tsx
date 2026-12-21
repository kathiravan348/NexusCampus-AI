import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { LearnerNamesProvider } from "../m61/usePatientName";
import { ChecklistsTab } from "./ChecklistsTab";
import { ExchangeTab } from "./ExchangeTab";
import { LearnersTab } from "./LearnersTab";
import { TransfersTab } from "./TransfersTab";

/**
 * M69 International & mobility (NEX-532): read-only screens (D192 rules 5 and 7, D197).
 * Restricted to `m69.international.read` (deny by default). L1: cached rows stay visible
 * offline under a status line; checklists are sealed and need a connection. Only the selected tab mounts.
 */
export function InternationalPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("learners");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  if (!permissions.includes("m69.international.read")) return <Forbidden />;

  const canReadLearners = permissions.includes("m13.learner.read");

  const items = [
    {
      value: "learners",
      label: t("m69.tab.learners"),
      content: <LearnersTab />,
    },
    {
      value: "exchange",
      label: t("m69.tab.exchange"),
      content: <ExchangeTab />,
    },
    {
      value: "transfers",
      label: t("m69.tab.transfers"),
      content: <TransfersTab />,
    },
    {
      value: "checklists",
      label: t("m69.tab.checklists"),
      content: <ChecklistsTab />,
    },
  ];

  const tabs = (
    <Tabs
      key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
      ariaLabel={t("m69.nav.title")}
      className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
      dir={getDirection(locale)}
      value={items.some((item) => item.value === tab) ? tab : items[0]?.value}
      onValueChange={setTab}
      items={items}
    />
  );

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m69.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m69.page.intro")}</p>
      </header>
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m69.page.offlineCached")}
        </p>
      )}
      {canReadLearners ? <LearnerNamesProvider>{tabs}</LearnerNamesProvider> : tabs}
    </div>
  );
}

export default InternationalPage;
