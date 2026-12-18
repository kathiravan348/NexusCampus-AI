import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { LearnerNamesProvider } from "../m61/usePatientName";
import { AiAdviceTab } from "./AiAdviceTab";
import { ApplicationsTab } from "./ApplicationsTab";
import { DrivesTab } from "./DrivesTab";
import { GuidanceTab } from "./GuidanceTab";

/**
 * M67 Placement & careers (NEX-530): read-only screens (D192 rules 7 and 8, D197).
 * Only the selected tab mounts so applications, offers, guidance sessions and AI advice
 * load only when opened. Every AI row is labelled "AI suggestion — a person decides".
 */
export function PlacementPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("drives");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  if (!permissions.includes("m67.placement.read")) return <Forbidden />;

  const canReadLearners = permissions.includes("m13.learner.read");
  const canReadPrograms = permissions.includes("m15.structure.read");
  const canManage = permissions.includes("m67.placement.manage");
  const canSubmit = permissions.includes("m67.application.submit");
  const canDecide = permissions.includes("m67.match.decide");

  const items = [
    {
      value: "drives",
      label: t("m67.tab.drives"),
      content: <DrivesTab canReadPrograms={canReadPrograms} canManage={canManage} />,
    },
    {
      value: "applications",
      label: t("m67.tab.applications"),
      content: <ApplicationsTab canManage={canManage} canSubmit={canSubmit} />,
    },
    {
      value: "guidance",
      label: t("m67.tab.guidance"),
      content: <GuidanceTab canManage={canManage} />,
    },
    {
      value: "ai-advice",
      label: t("m67.tab.aiAdvice"),
      content: <AiAdviceTab canSubmit={canSubmit} canDecide={canDecide} />,
    },
  ];

  const tabs = (
    <Tabs
      key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
      ariaLabel={t("m67.nav.title")}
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
        <h1 className="text-page-title font-semibold text-text-primary">{t("m67.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m67.page.intro")}</p>
      </header>
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m67.page.offline")}
        </p>
      )}
      {canReadLearners ? <LearnerNamesProvider>{tabs}</LearnerNamesProvider> : tabs}
    </div>
  );
}

export default PlacementPage;
