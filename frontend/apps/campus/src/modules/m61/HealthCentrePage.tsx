import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { AllergiesTab } from "./AllergiesTab";
import { ImmunisationsTab } from "./ImmunisationsTab";
import { IncidentsTab } from "./IncidentsTab";
import { MedicationTab } from "./MedicationTab";
import { LearnerNamesProvider } from "./usePatientName";
import { VisitsTab } from "./VisitsTab";

/**
 * M61 Health centre (NEX-520, NEX-571): restricted health screens (D192 rule 2, no AI).
 * Only the open tab is mounted so each audited sensitive read runs only when opened.
 * A role with only `m61.medication.administer` sees only the Medication tab.
 */
export function HealthCentrePage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("visits");
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const healthRead = permissions.includes("m61.health.read");
  const medicationRead = healthRead || permissions.includes("m61.medication.administer");
  if (!healthRead && !medicationRead) return <Forbidden />;

  const canReadLearners = permissions.includes("m13.learner.read");
  const items = [];
  if (healthRead) {
    items.push(
      { value: "visits", label: t("m61.tab.visits"), content: <VisitsTab /> },
      { value: "allergies", label: t("m61.tab.allergies"), content: <AllergiesTab /> },
      { value: "immunisations", label: t("m61.tab.immunisations"), content: <ImmunisationsTab /> },
      { value: "incidents", label: t("m61.tab.incidents"), content: <IncidentsTab /> },
    );
  }
  if (medicationRead) {
    items.push({ value: "medication", label: t("m61.tab.medication"), content: <MedicationTab /> });
  }

  const tabs = (
    <Tabs
      key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
      ariaLabel={t("m61.nav.title")}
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
        <h1 className="text-page-title font-semibold text-text-primary">{t("m61.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m61.page.intro")}</p>
      </header>
      <p className="rounded-md border border-border-default bg-bg-raised px-3 py-2 text-body-sm text-text-secondary">
        {t("m61.page.restricted")}
      </p>
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m61.page.offline")}
        </p>
      )}
      {canReadLearners ? <LearnerNamesProvider>{tabs}</LearnerNamesProvider> : tabs}
    </div>
  );
}

export default HealthCentrePage;
