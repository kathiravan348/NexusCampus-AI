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
import { ClubsTab } from "./ClubsTab";
import { EventsTab } from "./EventsTab";
import { HousesTab } from "./HousesTab";
import { PlanDraftsTab } from "./PlanDraftsTab";
import { RegistrationsTab } from "./RegistrationsTab";

/**
 * M64 Events, clubs & activities (NEX-527): read-only screens (D192 rules 1, 2 and 8, D197).
 * Only the selected tab mounts so clubs, registrations, houses and plan drafts load only when opened.
 * Writes and offline door check-ins (L2) come with NEX-586 / NEX-587.
 */
export function EventsPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("events");
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const canRead = permissions.includes("m64.events.read");
  if (!canRead) return <Forbidden />;

  const canManage = permissions.includes("m64.events.manage");
  const canReadLearners = permissions.includes("m13.learner.read");

  const items = [
    {
      value: "events",
      label: t("m64.tab.events"),
      content: <EventsTab canManage={canManage} />,
    },
    {
      value: "clubs",
      label: t("m64.tab.clubs"),
      content: <ClubsTab canManage={canManage} />,
    },
    ...(!canManage
      ? [
          {
            value: "registrations",
            label: t("m64.tab.registrations"),
            content: <RegistrationsTab />,
          },
        ]
      : []),
    {
      value: "houses",
      label: t("m64.tab.houses"),
      content: <HousesTab canManage={canManage} />,
    },
    ...(canManage
      ? [
          {
            value: "plan-drafts",
            label: t("m64.tab.planDrafts"),
            content: <PlanDraftsTab />,
          },
        ]
      : []),
  ];

  const tabs = (
    <Tabs
      key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
      ariaLabel={t("m64.nav.title")}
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
        <h1 className="text-page-title font-semibold text-text-primary">{t("m64.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m64.page.intro")}</p>
      </header>
      <ModuleFigures moduleId="M64" />
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m64.page.offline")}
        </p>
      )}
      {canReadLearners ? <LearnerNamesProvider>{tabs}</LearnerNamesProvider> : tabs}
    </div>
  );
}

export default EventsPage;
