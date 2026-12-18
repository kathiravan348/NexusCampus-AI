import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { AiOutreachTab } from "./AiOutreachTab";
import { AlumniTab } from "./AlumniTab";
import { DonationsTab } from "./DonationsTab";
import { EventsTab } from "./EventsTab";
import { FundraisingTab } from "./FundraisingTab";

/**
 * M70 Alumni & fundraising (NEX-533): read-only screens (D192 rules 3, 7 and 8, D197).
 * Restricted to `m70.alumni.read` (deny by default); the Donations tab appears only with
 * `m70.donation.manage` so `/donations` is never requested otherwise. L1 online only:
 * offline shows "Needs a connection" and renders no cached rows. Only the selected tab mounts.
 */
export function AlumniPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("alumni");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  if (!permissions.includes("m70.alumni.read")) return <Forbidden />;

  const canReadDonations = permissions.includes("m70.donation.manage");
  const canReadPrograms = permissions.includes("m15.structure.read");

  const items = [
    {
      value: "alumni",
      label: t("m70.tab.alumni"),
      content: <AlumniTab canReadPrograms={canReadPrograms} />,
    },
    {
      value: "events",
      label: t("m70.tab.events"),
      content: <EventsTab />,
    },
    {
      value: "fundraising",
      label: t("m70.tab.fundraising"),
      content: <FundraisingTab />,
    },
    ...(canReadDonations
      ? [
          {
            value: "donations",
            label: t("m70.tab.donations"),
            content: <DonationsTab />,
          },
        ]
      : []),
    {
      value: "ai-outreach",
      label: t("m70.tab.aiOutreach"),
      content: <AiOutreachTab />,
    },
  ];

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m70.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m70.page.intro")}</p>
      </header>
      {!online ? (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m70.page.offline")}
        </p>
      ) : (
        <Tabs
          key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
          ariaLabel={t("m70.nav.title")}
          className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
          dir={getDirection(locale)}
          value={items.some((item) => item.value === tab) ? tab : items[0]?.value}
          onValueChange={setTab}
          items={items}
        />
      )}
    </div>
  );
}

export default AlumniPage;
