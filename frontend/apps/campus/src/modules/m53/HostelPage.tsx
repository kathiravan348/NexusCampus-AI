import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { ModuleFigures } from "../../app/ModuleFigures";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { LearnerNamesProvider } from "../m61/usePatientName";
import { AllocationsTab } from "./AllocationsTab";
import { BlocksTab } from "./BlocksTab";
import { MessTab } from "./MessTab";
import { OutPassesTab } from "./OutPassesTab";
import { RollCallsTab } from "./RollCallsTab";
import { SuggestionsTab } from "./SuggestionsTab";

/**
 * M53 Hostel & boarding (NEX-526): read-only screens (D192 rules 1, 3 and 8, D197).
 * Only the selected tab mounts so rooms, allocations, roll calls, out-passes, mess and suggestions load only when
 * opened. Writes and offline roll calls (L2) come with NEX-584 / NEX-585.
 */
export function HostelPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("blocks");
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const canRead = permissions.includes("m53.hostel.read");
  const canManage = permissions.includes("m53.hostel.manage");
  const canRollCall = canManage || permissions.includes("m53.rollcall.record");
  const canFamily =
    canRead ||
    permissions.includes("m53.outpass.request") ||
    permissions.includes("m53.outpass.approve");
  if (!canRead && !canRollCall && !canFamily) return <Forbidden />;

  const canReadLearners = permissions.includes("m13.learner.read");
  const items = [];
  if (canRead) {
    items.push(
      {
        value: "blocks",
        label: t("m53.tab.blocks"),
        content: <BlocksTab canManage={canManage} />,
      },
      {
        value: "allocations",
        label: t("m53.tab.allocations"),
        content: <AllocationsTab />,
      },
    );
  }
  if (canRollCall) {
    items.push({
      value: "roll-calls",
      label: t("m53.tab.rollCalls"),
      content: <RollCallsTab canReadBlocks={canRead} />,
    });
  }
  if (canFamily) {
    items.push(
      {
        value: "out-passes",
        label: t("m53.tab.outPasses"),
        content: <OutPassesTab />,
      },
      {
        value: "mess",
        label: t("m53.tab.mess"),
        content: <MessTab canReadBlocks={canRead} />,
      },
    );
  }
  if (canManage) {
    items.push({
      value: "suggestions",
      label: t("m53.tab.suggestions"),
      content: <SuggestionsTab />,
    });
  }

  const tabs = (
    <Tabs
      key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
      ariaLabel={t("m53.nav.title")}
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
        <h1 className="text-page-title font-semibold text-text-primary">{t("m53.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m53.page.intro")}</p>
      </header>
      <ModuleFigures moduleId="M53" />
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m53.page.offline")}
        </p>
      )}
      {canReadLearners ? <LearnerNamesProvider>{tabs}</LearnerNamesProvider> : tabs}
    </div>
  );
}

export default HostelPage;
