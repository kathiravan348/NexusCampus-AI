import { getDirection, useText } from "@nexus/i18n";
import { useMe, useStaffEmployments } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { ModuleFigures } from "../../app/ModuleFigures";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { PositionList } from "./PositionList";
import { RecruitmentList } from "./RecruitmentList";
import { HrQueryState, StaffList } from "./StaffList";

/**
 * HR & recruitment (M47, L1 cached reads only): staff records with onboarding tasks, approved
 * positions, and recruitment (job posts, applicants, interviews, offers and AI CV suggestions).
 */
export function HrPage() {
  const t = useText();
  const { locale } = useRuntime();
  const me = useMe();
  const staff = useStaffEmployments();
  const [tab, setTab] = useState("staff");
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const [selectedJobPostId, setSelectedJobPostId] = useState<string | null>(null);
  const [selectedApplicantId, setSelectedApplicantId] = useState<string | null>(null);

  if (!me.data || readFailed(me)) return <HrQueryState query={me} />;

  const canReadRecruitment = me.data.permissions.includes("m47.recruitment.read");
  const activeTab = tab === "recruitment" && !canReadRecruitment ? "staff" : tab;

  return (
    <div className="min-w-0 space-y-4">
      <header className="min-w-0 space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m47.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m47.page.intro")}</p>
        <LastSynced updatedAt={staff.dataUpdatedAt} />
      </header>
      <ModuleFigures moduleId="M47" />
      <Tabs
        ariaLabel={t("m47.page.tabs")}
        dir={getDirection(locale)}
        value={activeTab}
        onValueChange={setTab}
        items={[
          {
            value: "staff",
            label: t("m47.tab.staff"),
            content: <StaffList selectedId={selectedStaffId} onSelect={setSelectedStaffId} />,
          },
          {
            value: "positions",
            label: t("m47.tab.positions"),
            content: <PositionList />,
          },
          ...(canReadRecruitment
            ? [
                {
                  value: "recruitment",
                  label: t("m47.tab.recruitment"),
                  content: (
                    <RecruitmentList
                      selectedJobPostId={selectedJobPostId}
                      onSelectJobPost={setSelectedJobPostId}
                      selectedApplicantId={selectedApplicantId}
                      onSelectApplicant={setSelectedApplicantId}
                    />
                  ),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}

export default HrPage;
