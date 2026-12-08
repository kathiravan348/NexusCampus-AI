import { getDirection, useText } from "@nexus/i18n";
import { useMe, useStaffEmployments } from "@nexus/services";
import { EmptyState, Select, Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { TimeQueryState, useM49StaffName } from "../m49/StaffPicker";
import { DevelopmentTab } from "./DevelopmentTab";
import { GoalsTab } from "./GoalsTab";
import { ObservationsTab } from "./ObservationsTab";
import { ReviewsTab } from "./ReviewsTab";

interface SelectedStaff {
  readonly id: string;
  readonly staffProfileId: string;
}

function AppraisalStaffPicker({
  value,
  onChange,
}: {
  readonly value: string | null;
  readonly onChange: (staff: SelectedStaff | null) => void;
}) {
  const t = useText();
  const employments = useStaffEmployments();
  const staffName = useM49StaffName();

  if (!employments.data || readFailed(employments)) return <TimeQueryState query={employments} />;

  const staff = employments.data.items;
  return (
    <Select
      label={t("m50.picker.label")}
      value={value ?? ""}
      onChange={(event) => onChange(staff.find((row) => row.id === event.target.value) ?? null)}
      options={[
        { value: "", label: t("m50.picker.all") },
        ...staff.map((row, index) => ({
          value: row.id,
          label: staffName(row.staffProfileId, index),
        })),
      ]}
      className="min-h-11"
      containerClassName="max-w-sm"
    />
  );
}

export function AppraisalPage() {
  const t = useText();
  const { locale } = useRuntime();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("goals");
  const [selectedStaff, setSelectedStaff] = useState<SelectedStaff | null>(null);

  if (!me.data || readFailed(me)) return <TimeQueryState query={me} />;

  const permissions = me.data.permissions;
  const manager = permissions.includes("m50.appraisal.manage");
  // The staff directory links the employment and profile IDs used by the appraisal endpoints.
  const canPickStaff = manager && permissions.includes("m47.staff.read");
  const staff = canPickStaff ? selectedStaff : null;
  const ownProfileId =
    me.data.roleProfiles.find(
      (profile) => profile.kind === "staff" && profile.personId === me.data.person.id,
    )?.id ?? null;
  const employmentId = staff?.id ?? null;
  const profileId = staff?.staffProfileId ?? null;

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m50.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m50.page.intro")}</p>
      </header>
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m50.offline.note")}
        </p>
      )}
      {canPickStaff && <AppraisalStaffPicker value={employmentId} onChange={setSelectedStaff} />}
      <Tabs
        ariaLabel={t("m50.page.tabs")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11"
        dir={getDirection(locale)}
        value={tab}
        onValueChange={setTab}
        items={[
          {
            value: "goals",
            label: t("m50.tab.goals"),
            content: <GoalsTab employmentId={employmentId} />,
          },
          {
            value: "observations",
            label: t("m50.tab.observations"),
            content: online ? (
              <ObservationsTab
                key={profileId}
                manager={manager}
                profileId={manager ? profileId : ownProfileId}
              />
            ) : (
              <EmptyState title={t("m50.offline.connect")} />
            ),
          },
          {
            value: "reviews",
            label: t("m50.tab.reviews"),
            content: (
              <ReviewsTab
                key={`${employmentId}-${online}`}
                employmentId={employmentId}
                manager={manager}
                online={online}
              />
            ),
          },
          {
            value: "development",
            label: t("m50.tab.development"),
            content: (
              <DevelopmentTab
                profileId={profileId}
                canReadPd={permissions.includes("m50.pd.read")}
              />
            ),
          },
        ]}
      />
    </div>
  );
}

export default AppraisalPage;
