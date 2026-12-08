import { getDirection, useText } from "@nexus/i18n";
import { useAssets, useMe, usePracticalCompetencies } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState, type ReactNode } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { PracticalActions } from "./PracticalActions";
import { SafetyTab } from "./SafetyTab";

export function LabPage() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const online = useOnline();
  const me = useMe();
  const competencies = usePracticalCompetencies();
  const assets = useAssets();
  const [tab, setTab] = useState("safety");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions, person, roleProfiles } = me.data;
  const manage = permissions.includes("m89.lab.manage");
  const showPractical = manage || permissions.includes("m89.signoff.record");
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format();
  const staffProfile = roleProfiles.find(
    (profile) =>
      profile.kind === "staff" &&
      profile.personId === person.id &&
      profile.status === "active" &&
      profile.effectiveFrom <= today &&
      (profile.effectiveTo === null || profile.effectiveTo >= today),
  );

  const renderTabs = (practical?: ReactNode) => (
    <Tabs
      ariaLabel={t("m89.nav.title")}
      className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
      dir={getDirection(locale)}
      value={practical ? tab : "safety"}
      onValueChange={setTab}
      items={[
        {
          value: "safety",
          label: t("m89.tab.safety"),
          content: <SafetyTab assets={assets} competencies={showPractical ? null : competencies} />,
        },
        ...(practical
          ? [{ value: "practical", label: t("m89.tab.practical"), content: practical }]
          : []),
      ]}
    />
  );

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m89.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m89.page.intro")}</p>
      </header>
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m89.page.offline")}
        </p>
      )}
      {showPractical ? (
        <PracticalActions
          competencies={competencies}
          assets={assets}
          staffProfileId={staffProfile?.id ?? null}
          manage={manage}
          renderTabs={renderTabs}
        />
      ) : (
        renderTabs()
      )}
    </div>
  );
}

export default LabPage;
