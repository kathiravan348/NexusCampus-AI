import type { StaffMember } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useLeaveBalances, useMe, useShiftAssignments, useStaffMembers } from "@nexus/services";
import { EmptyState, Select } from "@nexus/ui-core";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { useStaffNames } from "../../app/useStaffNames";
import { LoadState, readFailed } from "../m35/MasteryList";
import { dayIn, useStaffName } from "../m41/SessionSchedule";

export interface TimeQueryStateProps {
  readonly query: {
    readonly data: unknown;
    readonly isError: boolean;
    readonly error: unknown;
    readonly refetch: () => unknown;
  };
}

/** Shared loading, error and uncached-offline state for M49 L1 reads. */
export function TimeQueryState({ query }: TimeQueryStateProps) {
  const t = useText();
  const online = useOnline();
  if (readFailed(query)) return <LoadState retry={query.refetch} />;
  if (!online && !query.data) return <EmptyState title={t("m49.offline.loadMore")} />;
  return <LoadState />;
}

/** Staff display name from the staff list where the viewer may read it, else via `useStaffName`, with a numbered fallback when another name is unavailable. */
export function useM49StaffName() {
  const t = useText();
  const me = useMe();
  const names = useStaffNames();
  const staffName = useStaffName();
  const fallback = t("m41.sessions.staff");
  return (staffProfileId: string, index?: number) => {
    const listed = names.get(staffProfileId);
    if (listed !== undefined) return listed;
    const resolved = staffName(staffProfileId);
    if (resolved !== fallback) return resolved;
    if (
      me.data?.roleProfiles.some(
        (profile) => profile.id === staffProfileId && profile.personId === me.data.person.id,
      )
    ) {
      return me.data.person.legalName;
    }
    return index !== undefined
      ? t("m49.staff.numbered", { number: index + 1 })
      : t("m49.staff.unknown");
  };
}

export interface StaffPickerProps {
  readonly value: string | null;
  readonly onChange: (staffProfileId: string | null) => void;
  readonly ownStaffProfileId: string | null;
  readonly canReadAllLeave: boolean;
}

/**
 * Staff member selector for admins (`m49.policy.manage`) and approvers (`m49.leave.approve`): the staff
 * list by name, those who left at the end. Without the right to read it, everyone with a shift or leave.
 */
export function StaffPicker({
  value,
  onChange,
  ownStaffProfileId,
  canReadAllLeave,
}: StaffPickerProps) {
  const t = useText();
  const { timeZone } = useRuntime();
  const staffName = useM49StaffName();
  const readsStaff = useMe().data?.permissions.includes("m47.staff.read") ?? false;
  const members = useStaffMembers(readsStaff);
  const assignments = useShiftAssignments(null, !readsStaff);
  const balances = useLeaveBalances(null, !readsStaff && canReadAllLeave);
  const today = dayIn(timeZone, new Date());
  const left = (row: StaffMember) => Number(row.effectiveTo !== null && row.effectiveTo < today);
  const listed = readsStaff
    ? [...(members.data?.items ?? [])].sort((a, b) => left(a) - left(b))
    : [...(assignments.data?.items ?? []), ...(balances.data?.items ?? [])].sort((a, b) =>
        a.staffProfileId.localeCompare(b.staffProfileId),
      );
  const others = new Set([...listed.map((row) => row.staffProfileId), ...(value ? [value] : [])]);
  if (ownStaffProfileId !== null) others.delete(ownStaffProfileId);
  return (
    <Select
      label={t("m49.picker.label")}
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value || null)}
      options={[
        { value: "", label: t("m49.picker.mine") },
        ...[...others].map((id, index) => ({ value: id, label: staffName(id, index) })),
      ]}
      className="min-h-11"
      containerClassName="max-w-sm"
    />
  );
}
