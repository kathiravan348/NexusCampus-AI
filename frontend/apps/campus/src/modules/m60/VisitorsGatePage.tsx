import { PickupChanges } from "../m52/PickupChanges";
import { getDirection, useText } from "@nexus/i18n";
import { useEntitlements, useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { ReaderResults } from "./ReaderResults";
import { GatePickup } from "./GatePickup";
import { GateLogTab } from "./GateLogTab";
import { PassesTab } from "./PassesTab";
import { RestrictionsTab } from "./RestrictionsTab";

/** M60 Visitors & gate (NEX-518): read screens. Writes and the L3 gate outbox come with NEX-565 / NEX-566. */
export function VisitorsGatePage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const modules = useEntitlements().data?.items;
  const transport = modules?.some((e) => e.moduleId === "M52" && e.enabled);
  const [tab, setTab] = useState("passes");
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const visitorRead = permissions.includes("m60.visitor.read");
  const gateRecord = permissions.includes("m60.gate.record");
  const restrictionRead = gateRecord || permissions.includes("m60.pickup.verify");
  if (!visitorRead && !gateRecord && !restrictionRead) return <Forbidden />;

  const items = [];
  if (visitorRead) {
    items.push({ value: "passes", label: t("m60.tab.passes"), content: <PassesTab /> });
  }
  if (gateRecord) {
    items.push({
      value: "gate",
      label: t("m60.tab.gate"),
      content: <GateLogTab visitorRead={visitorRead} />,
    });
  }
  if (permissions.includes("m60.pickup.verify")) {
    items.push({ value: "pickup", label: t("m60.pickup.title"), content: <GatePickup /> });
  }
  if (
    gateRecord &&
    permissions.includes("m80.reader.supervise") &&
    modules?.some((e) => e.moduleId === "M80" && e.enabled)
  ) {
    items.push({
      value: "readerResults",
      label: t("m80.reader.results"),
      content: <ReaderResults />,
    });
  }
  if (restrictionRead) {
    items.push({
      value: "restrictions",
      label: t("m60.tab.restrictions"),
      content: <RestrictionsTab />,
    });
  }

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m60.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m60.page.intro")}</p>
      </header>
      {transport && permissions.includes("m60.pickup.verify") && <PickupChanges desk="gate" />}
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m60.page.offline")}
        </p>
      )}
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m60.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={items.some((item) => item.value === tab) ? tab : items[0]?.value}
        onValueChange={setTab}
        items={items}
      />
    </div>
  );
}

export default VisitorsGatePage;
