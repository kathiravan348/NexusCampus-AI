import type { AttendanceMarkInput } from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n";
export const statuses = ["present", "absent", "late", "excused"] as const;
export const markLabels: Record<AttendanceMarkInput["status"], MessageKey> = {
  present: "m17.mark.present",
  absent: "m17.mark.absent",
  late: "m17.mark.late",
  excused: "m17.mark.excused",
  on_leave: "m17.mark.onLeave",
  remote: "m17.mark.remote",
};

export function rollLabels(
  entries: readonly { learnerId: string; rollNumber: string | null }[],
  names: ReadonlyMap<string, string | undefined>,
  t: ReturnType<typeof import("@nexus/i18n").useText>,
) {
  return new Map(
    entries.map(({ learnerId, rollNumber }) => [
      learnerId,
      names.get(learnerId) ||
        (rollNumber
          ? t("m17.rollCall.learner", { roll: rollNumber })
          : t("m17.rollCall.unnumbered")),
    ]),
  );
}
