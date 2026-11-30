import type { TestSeries } from "@nexus/contracts";
import { getDirection, useText } from "@nexus/i18n";
import { useTestSeries } from "@nexus/services";
import { Button, Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";
import { DoubtList } from "./DoubtList";
import { LearnerPrepReport } from "./LearnerPrepReport";
import { SeriesRanks } from "./SeriesRanks";
import { TestSeriesList } from "./TestSeriesList";

/** Coaching & test prep (M40, L2 reads): series and ranks, doubts with answers, learner plans and reports. */
export function TestPrepPage() {
  const t = useText();
  const { locale } = useRuntime();
  const series = useTestSeries();
  const [tab, setTab] = useState("series");
  const [open, setOpen] = useState<TestSeries | null>(null);

  return (
    <div className="min-w-0 space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m40.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m40.page.intro")}</p>
        <LastSynced updatedAt={series.dataUpdatedAt} />
      </header>
      <Tabs
        ariaLabel={t("m40.nav.title")}
        dir={getDirection(locale)}
        value={tab}
        onValueChange={setTab}
        items={[
          {
            value: "series",
            label: t("m40.tabs.series"),
            content: open ? (
              <div className="space-y-4">
                <Button variant="secondary" className="min-h-11" onClick={() => setOpen(null)}>
                  {t("m40.ranks.back")}
                </Button>
                <SeriesRanks series={open} />
              </div>
            ) : (
              <TestSeriesList onOpen={setOpen} />
            ),
          },
          { value: "doubts", label: t("m40.tabs.doubts"), content: <DoubtList /> },
          { value: "learners", label: t("m40.tabs.learners"), content: <LearnerPrepReport /> },
        ]}
      />
    </div>
  );
}

export default TestPrepPage;
