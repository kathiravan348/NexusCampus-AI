import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { LearnerNamesProvider } from "../m61/usePatientName";
import { CounsellingTab } from "./CounsellingTab";
import { IncidentsTab } from "./IncidentsTab";
import { PointsTab } from "./PointsTab";
import { RiskSignalsTab } from "./RiskSignalsTab";
import { SafeguardingTab } from "./SafeguardingTab";

/**
 * M62 Wellbeing & safeguarding (NEX-521): restricted read-only screens (D192 rule 2, D199).
 * Only the open tab is mounted so each audited sensitive read runs only when opened.
 * Writes and decisions come with NEX-572 / NEX-573.
 */
export function WellbeingPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("points");
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const behaviourRead = permissions.includes("m62.behaviour.read");
  const behaviourRecord = permissions.includes("m62.behaviour.record");
  const counsellingManage = permissions.includes("m62.counselling.manage");
  const safeguardingManage = permissions.includes("m62.safeguarding.manage");
  if (!behaviourRead && !behaviourRecord && !counsellingManage && !safeguardingManage) {
    return <Forbidden />;
  }

  const canReadLearners = permissions.includes("m13.learner.read");
  const items = [];
  if (behaviourRead || behaviourRecord) {
    items.push({
      value: "points",
      label: t("m62.tab.points"),
      content: <PointsTab ownOnly={!behaviourRead} />,
    });
  }
  if (behaviourRead) {
    items.push({
      value: "incidents",
      label: t("m62.tab.incidents"),
      content: <IncidentsTab />,
    });
  }
  if (counsellingManage) {
    items.push({
      value: "counselling",
      label: t("m62.tab.counselling"),
      content: <CounsellingTab />,
    });
  }
  if (safeguardingManage) {
    items.push(
      { value: "safeguarding", label: t("m62.tab.safeguarding"), content: <SafeguardingTab /> },
      { value: "risk-signals", label: t("m62.tab.riskSignals"), content: <RiskSignalsTab /> },
    );
  }

  const tabs = (
    <Tabs
      key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
      ariaLabel={t("m62.nav.title")}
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
        <h1 className="text-page-title font-semibold text-text-primary">{t("m62.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m62.page.intro")}</p>
      </header>
      <p className="rounded-md border border-border-default bg-bg-raised px-3 py-2 text-body-sm text-text-secondary">
        {t("m62.page.restricted")}
      </p>
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m62.page.offline")}
        </p>
      )}
      {canReadLearners ? <LearnerNamesProvider>{tabs}</LearnerNamesProvider> : tabs}
    </div>
  );
}

export default WellbeingPage;
