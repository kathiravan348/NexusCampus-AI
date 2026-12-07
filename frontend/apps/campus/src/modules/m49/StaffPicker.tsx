import { useText } from "@nexus/i18n";
import {
  useLeaveBalances,
  useMe,
  useShiftAssignments,
  useStaffAttendanceDays,
  useStaffClockEvents,
  useStaffLeaveRequests,
} from "@nexus/services";
import { EmptyState, Select } from "@nexus/ui-core";
import { useOnline } from "../../app/RouteGuard";
import { LoadState, readFailed } from "../m35/MasteryList";
import { useStaffName } from "../m41/SessionSchedule";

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

/** Filters unfiltered tenant rows to the viewer's own profile when no staff member is selected. */
export function scopeToStaff<T extends { readonly staffProfileId: string }>(
  items: readonly T[],
  staffProfileId: string | null,
  ownStaffProfileId: string | null,
): readonly T[] {
  if (staffProfileId !== null) return items;
  if (ownStaffProfileId === null) return [];
  return items.filter((row) => row.staffProfileId === ownStaffProfileId);
}

/** Staff display name via `useStaffName`, with a numbered fallback when another name is unavailable. */
export function useM49StaffName() {
  const t = useText();
  const me = useMe();
  const staffName = useStaffName();
  const fallback = t("m41.sessions.staff");
  return (staffProfileId: string, index?: number) => {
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

function uniqueOtherIds(
  groups: readonly (readonly { readonly staffProfileId: string }[] | undefined)[],
  ownStaffProfileId: string | null,
  selected: string | null,
): string[] {
  const ids = new Set<string>();
  for (const rows of groups) {
    if (!rows) continue;
    for (const row of rows) {
      if (row.staffProfileId !== ownStaffProfileId) ids.add(row.staffProfileId);
    }
  }
  if (selected !== null && selected !== ownStaffProfileId) ids.add(selected);
  return [...ids].sort((a, b) => a.localeCompare(b));
}

function StaffSelect({
  value,
  onChange,
  otherIds,
}: {
  readonly value: string | null;
  readonly onChange: (staffProfileId: string | null) => void;
  readonly otherIds: readonly string[];
}) {
  const t = useText();
  const staffName = useM49StaffName();
  const options = [
    { value: "", label: t("m49.picker.mine") },
    ...otherIds.map((id, index) => ({ value: id, label: staffName(id, index) })),
  ];
  return (
    <Select
      label={t("m49.picker.label")}
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value || null)}
      options={options}
      className="min-h-11"
      containerClassName="max-w-sm"
    />
  );
}

function StaffPickerAttendanceOnly({
  value,
  onChange,
  ownStaffProfileId,
}: Omit<StaffPickerProps, "canReadAllLeave">) {
  const assignments = useShiftAssignments(null);
  const days = useStaffAttendanceDays(null);
  const events = useStaffClockEvents(null);
  const otherIds = uniqueOtherIds(
    [assignments.data?.items, days.data?.items, events.data?.items],
    ownStaffProfileId,
    value,
  );
  return <StaffSelect value={value} onChange={onChange} otherIds={otherIds} />;
}

function StaffPickerWithLeave({
  value,
  onChange,
  ownStaffProfileId,
}: Omit<StaffPickerProps, "canReadAllLeave">) {
  const assignments = useShiftAssignments(null);
  const days = useStaffAttendanceDays(null);
  const events = useStaffClockEvents(null);
  const balances = useLeaveBalances(null);
  const requests = useStaffLeaveRequests(null);
  const otherIds = uniqueOtherIds(
    [
      assignments.data?.items,
      days.data?.items,
      events.data?.items,
      balances.data?.items,
      requests.data?.items,
    ],
    ownStaffProfileId,
    value,
  );
  return <StaffSelect value={value} onChange={onChange} otherIds={otherIds} />;
}

export interface StaffPickerProps {
  readonly value: string | null;
  readonly onChange: (staffProfileId: string | null) => void;
  readonly ownStaffProfileId: string | null;
  readonly canReadAllLeave: boolean;
}

/** Staff member selector for admins (`m49.policy.manage`) and approvers (`m49.leave.approve`). */
export function StaffPicker({
  value,
  onChange,
  ownStaffProfileId,
  canReadAllLeave,
}: StaffPickerProps) {
  return canReadAllLeave ? (
    <StaffPickerWithLeave value={value} onChange={onChange} ownStaffProfileId={ownStaffProfileId} />
  ) : (
    <StaffPickerAttendanceOnly
      value={value}
      onChange={onChange}
      ownStaffProfileId={ownStaffProfileId}
    />
  );
}
