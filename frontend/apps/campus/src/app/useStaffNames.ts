import { useMe, useStaffMembers } from "@nexus/services";
import { useMemo } from "react";

/** Names of the staff by profile, for viewers who may read staff records; empty for everyone else. */
export function useStaffNames(): ReadonlyMap<string, string> {
  const me = useMe();
  const members = useStaffMembers(me.data?.permissions.includes("m47.staff.read") ?? false);
  return useMemo(
    () => new Map(members.data?.items.map((row) => [row.staffProfileId, row.name])),
    [members.data],
  );
}
