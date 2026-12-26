import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { AccessTab } from "./AccessTab";
import { AttendanceReaders } from "./AttendanceReaders";
import { ReaderDuties } from "./ReaderDuties";
import { DevicesTab } from "./DevicesTab";
import { EnergyTab } from "./EnergyTab";

/**
 * M80 smart campus (NEX-681): read only (D246, D257). Readings, certificates, door events and energy ideas are each
 * mounted, and requested, only with their own right. L0: door events are about people, so nothing stays on the device.
 */
export function SmartCampusPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const me = useMe();
  const [tab, setTab] = useState("devices");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const manage = permissions.includes("m80.devices.manage");
  const energy = permissions.includes("m80.energy.decide");
  const access = permissions.includes("m80.access.read");
  const readings = manage || energy || permissions.includes("m80.devices.read");
  if (!readings && !access) return <Forbidden />;

  const items = [
    {
      value: "devices",
      label: t("m80.tab.devices"),
      content: <DevicesTab showReadings={readings} showCertificates={manage} />,
    },
    ...(manage && permissions.includes("m80.reader.supervise")
      ? [{ value: "readers", label: t("m80.reader.title"), content: <AttendanceReaders /> }]
      : []),
    ...(permissions.includes("m80.reader.supervise")
      ? [{ value: "duties", label: t("m80.duty.title"), content: <ReaderDuties /> }]
      : []),
    ...(access ? [{ value: "access", label: t("m80.tab.access"), content: <AccessTab /> }] : []),
    ...(energy ? [{ value: "energy", label: t("m80.tab.energy"), content: <EnergyTab /> }] : []),
  ];

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m80.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m80.page.intro")}</p>
      </header>
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m80.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={items.some((item) => item.value === tab) ? tab : "devices"}
        onValueChange={setTab}
        items={items}
      />
    </div>
  );
}

export default SmartCampusPage;
