import { getDirection, useText } from "@nexus/i18n";
import { useCatalogueCourses } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";
import { CourseCatalogue } from "./CourseCatalogue";
import { LearnerPacks } from "./LearnerPacks";
import { SessionSchedule } from "./SessionSchedule";

/** Courses, sessions & packages (M41, L2 reads): courses with packs, sessions with bookings, learner packs. */
export function SessionCoursesPage() {
  const t = useText();
  const { locale } = useRuntime();
  const courses = useCatalogueCourses();
  const [tab, setTab] = useState("courses");

  return (
    <div className="min-w-0 space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m41.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m41.page.intro")}</p>
        <LastSynced updatedAt={courses.dataUpdatedAt} />
      </header>
      <Tabs
        ariaLabel={t("m41.nav.title")}
        dir={getDirection(locale)}
        value={tab}
        onValueChange={setTab}
        items={[
          { value: "courses", label: t("m41.tabs.courses"), content: <CourseCatalogue /> },
          { value: "sessions", label: t("m41.tabs.sessions"), content: <SessionSchedule /> },
          { value: "learners", label: t("m41.tabs.learners"), content: <LearnerPacks /> },
        ]}
      />
    </div>
  );
}

export default SessionCoursesPage;
