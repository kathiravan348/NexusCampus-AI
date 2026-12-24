import type { SubjectOffering, Teacher } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSubjectOfferings, useTeachers } from "@nexus/services";

/** The most rows that a list returns: a full page may leave some out. */
export const isWhole = (page: { total: number; items: readonly unknown[] } | undefined) =>
  page !== undefined && page.total <= page.items.length;

/** Names of the staff who can be given a class; only a manager of the structure may read them. */
export function useTeacherNames(canManage: boolean) {
  const t = useText();
  const teachers = useTeachers(canManage);
  const names = new Map(teachers.data?.items.map((row) => [row.staffProfileId, row.name]));
  return (id: string) => names.get(id) ?? t("m15.offering.formerStaff");
}

/** Periods a week of each teacher in one academic year. */
function loads(offerings: readonly SubjectOffering[]) {
  const sum = new Map<string, number>();
  for (const { staffProfileIds, weeklyPeriods } of offerings) {
    for (const id of staffProfileIds) sum.set(id, (sum.get(id) ?? 0) + (weeklyPeriods ?? 0));
  }
  return sum;
}

/** Choices of teachers of one institution, with the periods a week they already have that year. */
export function useTeacherOptions(
  institutionId: string | undefined,
  academicYearId: string | null,
) {
  const t = useText();
  const teachers = useTeachers();
  const year = useSubjectOfferings(academicYearId);
  // A cut-off list would show too few periods, so then no number is shown.
  const load = academicYearId !== null && isWhole(year.data) ? loads(year.data!.items) : null;
  const label = (row: Teacher) =>
    load
      ? `${row.name} · ${t("m15.subjects.weeklyPeriods", { count: load.get(row.staffProfileId) ?? 0 })}`
      : row.name;
  return (teachers.data?.items ?? [])
    .filter((row) => row.institutionId === institutionId)
    .map((row) => ({ value: row.staffProfileId, label: label(row) }));
}
