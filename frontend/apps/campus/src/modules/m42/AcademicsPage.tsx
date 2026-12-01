import { getDirection, useText } from "@nexus/i18n";
import { useProgramRequirements } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";
import { DegreeProgress } from "./DegreeProgress";
import { RegistrationWindows } from "./RegistrationWindows";
import { RequirementList } from "./RequirementList";

/** Higher-ed academics (M42, L2 reads): credit rules, elective registration, learners' degree progress. */
export function AcademicsPage() {
  const t = useText();
  const { locale } = useRuntime();
  const rules = useProgramRequirements();
  const [tab, setTab] = useState("requirements");

  return (
    <div className="min-w-0 space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m42.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m42.page.intro")}</p>
        <LastSynced updatedAt={rules.dataUpdatedAt} />
      </header>
      <Tabs
        ariaLabel={t("m42.nav.title")}
        dir={getDirection(locale)}
        value={tab}
        onValueChange={setTab}
        items={[
          {
            value: "requirements",
            label: t("m42.tabs.requirements"),
            content: <RequirementList />,
          },
          {
            value: "registration",
            label: t("m42.tabs.registration"),
            content: <RegistrationWindows />,
          },
          { value: "learners", label: t("m42.tabs.learners"), content: <DegreeProgress /> },
        ]}
      />
    </div>
  );
}

export default AcademicsPage;
