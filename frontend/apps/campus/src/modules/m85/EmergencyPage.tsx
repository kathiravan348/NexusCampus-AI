import { getDirection, useText } from "@nexus/i18n";
import { useEmergencyEvents, useMe, useServices } from "@nexus/services";
import { Badge, Banner, Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { AiDraftsTab } from "./AiDraftsTab";
import { CrisisLogTab } from "./CrisisLogTab";
import { EventsTab } from "./EventsTab";
import { MusterTab } from "./MusterTab";
import { ReunificationsTab } from "./ReunificationsTab";

/** M85 Emergency & safety (NEX-519): read screens. Writes and the L3 muster outbox come with NEX-568 / NEX-569. */
export function EmergencyPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("events");
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const emergencyRead = permissions.includes("m85.emergency.read");
  const musterRecord = permissions.includes("m85.muster.record");
  const emergencyManage = permissions.includes("m85.emergency.manage");
  const draftRead = emergencyManage || permissions.includes("m85.broadcast.send");
  const visitorRead = permissions.includes("m60.visitor.read");
  if (!emergencyRead && !musterRecord && !emergencyManage && !draftRead) return <Forbidden />;

  const items = [];
  if (emergencyRead) {
    items.push({ value: "events", label: t("m85.tab.events"), content: <EventsTab /> });
  }
  if (musterRecord) {
    items.push({
      value: "muster",
      label: t("m85.tab.muster"),
      content: <MusterTab canReadVisitors={visitorRead} />,
    });
    items.push({
      value: "reunifications",
      label: t("m85.tab.reunifications"),
      content: <ReunificationsTab />,
    });
  }
  if (emergencyManage) {
    items.push({ value: "crisis", label: t("m85.tab.crisis"), content: <CrisisLogTab /> });
  }
  if (draftRead) {
    items.push({ value: "drafts", label: t("m85.tab.drafts"), content: <AiDraftsTab /> });
  }

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m85.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m85.page.intro")}</p>
      </header>
      {emergencyRead && <ActiveEmergencyBanner />}
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m85.page.offline")}
        </p>
      )}
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m85.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={items.some((item) => item.value === tab) ? tab : items[0]?.value}
        onValueChange={setTab}
        items={items}
      />
    </div>
  );
}

/** Top banner for an active event: role="status" (never alert), no event title in live text. */
function ActiveEmergencyBanner() {
  const t = useText();
  const events = useEmergencyEvents();
  const active = events.data?.items.find((event) => event.status === "active");
  if (!active) return null;

  return (
    <Banner tone="warning" title={t("m85.banner.active")}>
      <Badge tone={active.mode === "real" ? "danger" : "warning"}>
        {t(`m85.event.mode.${active.mode}`)}
      </Badge>
    </Banner>
  );
}

export default EmergencyPage;
