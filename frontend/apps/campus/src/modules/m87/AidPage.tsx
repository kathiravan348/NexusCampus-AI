import { getDirection, useText } from "@nexus/i18n";
import { useAidSponsors, useMe } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { ApplicationsTab, type ApplicationsTabProps } from "./ApplicationsTab";
import { AwardsTab, Sponsors } from "./AwardsTab";

function StaffApplications(props: ApplicationsTabProps) {
  const sponsors = useAidSponsors();
  return (
    <>
      <ApplicationsTab {...props} sponsors={sponsors.data?.items ?? []} />
      {!props.manage && <Sponsors sponsors={sponsors} />}
    </>
  );
}

function StaffAwards() {
  const sponsors = useAidSponsors();
  return <AwardsTab sponsors={sponsors} />;
}

export function AidPage() {
  const t = useText();
  const { locale } = useRuntime();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("applications");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions, person, roleProfiles } = me.data;
  const read = permissions.includes("m87.aid.read");
  const manage = permissions.includes("m87.aid.manage");
  const guardian = roleProfiles.some((profile) => profile.kind === "guardian");
  const applicant = guardian || roleProfiles.some((profile) => profile.kind === "learner");
  const canApply = permissions.includes("m87.application.submit") && applicant;
  if (!read && !canApply) return <Forbidden />;

  const props = { manage, canApply, guardian, personId: person.id, online };
  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m87.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m87.page.intro")}</p>
      </header>
      {!online && (
        <div role="status" className="text-body-sm text-text-secondary">
          <p>{t("m87.page.offline")}</p>
          {(canApply || manage) && <p id="m87-offline">{t("m87.action.offline")}</p>}
        </div>
      )}
      <Tabs
        ariaLabel={t("m87.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={manage ? tab : "applications"}
        onValueChange={setTab}
        items={[
          {
            value: "applications",
            label: t("m87.tab.applications"),
            content: read ? <StaffApplications {...props} /> : <ApplicationsTab {...props} />,
          },
          ...(manage
            ? [
                {
                  value: "awards",
                  label: t("m87.tab.awards"),
                  content: read ? <StaffAwards /> : <AwardsTab />,
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}

export default AidPage;
