import type { ClassGroup } from "@nexus/contracts";
import { useMe } from "@nexus/services";

/** The class among these that the signed-in person leads, so that their screens open on it; "" for everyone else. */
export function useMyClass(rows: readonly ClassGroup[]): string {
  const me = useMe();
  const own = new Set(
    (me.data?.roleProfiles ?? [])
      .filter((row) => row.kind === "staff" && row.status === "active")
      .map((row) => row.id),
  );
  return (
    rows.find((row) => row.homeroomStaffProfileId !== null && own.has(row.homeroomStaffProfileId))
      ?.id ?? ""
  );
}
