import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { LearnerNamesProvider } from "../m61/usePatientName";
import { FitnessTab } from "./FitnessTab";
import { FixturesTab } from "./FixturesTab";
import { TeamsTab } from "./TeamsTab";
import { TrainingTab } from "./TrainingTab";

/**
 * M65 Sports & athletics (NEX-528): read-only screens (D192 rules 1, 2 and 8, D197, no AI).
 * Only the selected tab mounts so fixtures, training and restricted fitness records load only when opened.
 * Fitness records appear only to `m65.fitness.record` holders. Writes and offline pitch-side attendance (L2)
 * come with NEX-588 / NEX-589.
 */
export function SportsPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("teams");
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const canRead = permissions.includes("m65.sports.read");
  if (!canRead) return <Forbidden />;

  const canManage = permissions.includes("m65.sports.manage");
  const canReadFitness = permissions.includes("m65.fitness.record");
  const canReadLearners = permissions.includes("m13.learner.read");
  const canReadHouses = permissions.includes("m64.events.read");

  const items = [
    {
      value: "teams",
      label: t("m65.tab.teams"),
      content: <TeamsTab canManage={canManage} />,
    },
    {
      value: "fixtures",
      label: t("m65.tab.fixtures"),
      content: <FixturesTab canManage={canManage} canReadHouses={canReadHouses} />,
    },
    {
      value: "training",
      label: t("m65.tab.training"),
      content: <TrainingTab canManage={canManage} />,
    },
    ...(canReadFitness
      ? [
          {
            value: "fitness",
            label: t("m65.tab.fitness"),
            content: <FitnessTab canReadLearners={canReadLearners} />,
          },
        ]
      : []),
  ];

  const tabs = (
    <Tabs
      key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
      ariaLabel={t("m65.nav.title")}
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
        <h1 className="text-page-title font-semibold text-text-primary">{t("m65.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m65.page.intro")}</p>
      </header>
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m65.page.offline")}
        </p>
      )}
      {canReadLearners ? <LearnerNamesProvider>{tabs}</LearnerNamesProvider> : tabs}
    </div>
  );
}

export default SportsPage;
