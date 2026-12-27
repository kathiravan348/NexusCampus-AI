import { getDirection, useText } from "@nexus/i18n";
import { useAppraisalReviews, useMe, useStaffEmployments, useStaffGoals } from "@nexus/services";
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
  readonly staffProfileId: string | null;
}

interface StaffPickerProps {
  readonly value: string | null;
  readonly onChange: (staff: SelectedStaff | null) => void;
}

function StaffSelect({
  value,
  onChange,
  staff,
}: StaffPickerProps & { readonly staff: readonly SelectedStaff[] }) {
  const t = useText();
  const staffName = useM49StaffName();
  const unknownStaff = t("m49.staff.unknown");

  return (
    <Select
      label={t("m50.picker.label")}
      value={value ?? ""}
      onChange={(event) => onChange(staff.find((row) => row.id === event.target.value) ?? null)}
      options={[
        { value: "", label: t("m50.picker.prompt") },
        ...staff.map((row, index) => {
          const name = staffName(row.staffProfileId ?? row.id);
          return {
            value: row.id,
            label: name === unknownStaff ? t("m50.picker.numbered", { number: index + 1 }) : name,
          };
        }),
      ]}
      className="min-h-11"
      containerClassName="max-w-sm"
    />
  );
}

function DirectoryStaffPicker(props: StaffPickerProps) {
  const employments = useStaffEmployments();
  const staffName = useM49StaffName();
  if (!employments.data || readFailed(employments)) return <TimeQueryState query={employments} />;
  const left = (row: { readonly status: string }) => Number(row.status === "left");
  const name = (row: { readonly staffProfileId: string }) => staffName(row.staffProfileId);
  const staff = [...employments.data.items].sort(
    (a, b) => left(a) - left(b) || name(a).localeCompare(name(b)),
  );
  return <StaffSelect {...props} staff={staff} />;
}

function AppraisalStaffPicker(props: StaffPickerProps) {
  const online = useOnline();
  const goals = useStaffGoals();
  const reviews = useAppraisalReviews();
  const goalRows = readFailed(goals) ? [] : (goals.data?.items ?? []);
  const reviewRows = readFailed(reviews) ? [] : (reviews.data?.items ?? []);
  const ids = new Set([...goalRows, ...reviewRows].map((row) => row.staffEmploymentId));

  if (ids.size === 0) {
    if (!goals.data || readFailed(goals)) return <TimeQueryState query={goals} />;
    if (online && (!reviews.data || readFailed(reviews))) return <TimeQueryState query={reviews} />;
  }

  const staff = [...ids].sort().map((id) => ({ id, staffProfileId: null }));
  return <StaffSelect {...props} staff={staff} />;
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
  const canReadDirectory = manager && permissions.includes("m47.staff.read");
  const staff =
    manager && selectedStaff && (selectedStaff.staffProfileId !== null) === canReadDirectory
      ? selectedStaff
      : null;
  const ownProfileId =
    me.data.roleProfiles.find(
      (profile) => profile.kind === "staff" && profile.personId === me.data.person.id,
    )?.id ?? null;
  const employmentId = staff?.id ?? null;
  const profileId = staff?.staffProfileId ?? null;
  const needsDirectory = manager && !canReadDirectory;
  const pickStaff = manager && !staff ? <EmptyState title={t("m50.picker.prompt")} /> : null;
  const observations = !online ? (
    <EmptyState title={t("m50.offline.connect")} />
  ) : needsDirectory ? (
    <EmptyState title={t("m50.observations.needsDirectory")} />
  ) : (
    <ObservationsTab
      key={profileId}
      manager={manager}
      profileId={manager ? profileId : ownProfileId}
    />
  );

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
      {canReadDirectory ? (
        <DirectoryStaffPicker value={employmentId} onChange={setSelectedStaff} />
      ) : manager ? (
        <AppraisalStaffPicker value={employmentId} onChange={setSelectedStaff} />
      ) : null}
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
            content: pickStaff ?? <GoalsTab employmentId={employmentId} />,
          },
          {
            value: "observations",
            label: t("m50.tab.observations"),
            content: pickStaff ?? observations,
          },
          {
            value: "reviews",
            label: t("m50.tab.reviews"),
            content: pickStaff ?? (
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
            content: pickStaff ?? (
              <DevelopmentTab
                profileId={profileId}
                canReadPd={permissions.includes("m50.pd.read")}
                needsDirectory={needsDirectory}
              />
            ),
          },
        ]}
      />
    </div>
  );
}

export default AppraisalPage;
