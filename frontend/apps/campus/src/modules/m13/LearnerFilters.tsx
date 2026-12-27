import type { LearnerSort, LearnerStatus } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCalendars, useClassGroups } from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { Search } from "lucide-react";
import { useMemo } from "react";
import { todayIn } from "../m02/accessShared";
import { useRuntime } from "../../app/TenantRuntime";
import { currentYear } from "../m01/calendarYears";
import { LEARNER_STATUS } from "./LearnerProfile";

export interface LearnerView {
  readonly search: string;
  readonly status: LearnerStatus | "";
  readonly classGroupId: string;
  readonly sort: LearnerSort;
}
export const FIRST_VIEW: LearnerView = { search: "", status: "", classGroupId: "", sort: "name" };

const SORTS: readonly (readonly [LearnerSort, MessageKey])[] = [
  ["name", "m13.learners.sort.name"],
  ["number", "m13.learners.sort.number"],
  ["-admitted", "m13.learners.sort.newest"],
];

/** Classes of the running year; those of finished years have nobody in them now. */
function useClassesNow() {
  const { timeZone } = useRuntime();
  const classes = useClassGroups();
  const rows = useMemo(() => classes.data?.items ?? [], [classes.data]);
  const institutions = new Set(rows.map((row) => row.institutionId));
  const only = institutions.size === 1 ? [...institutions][0]! : null;
  const calendars = useCalendars(only);
  const year = currentYear(calendars.data?.items ?? [], todayIn(timeZone));
  return useMemo(
    () =>
      rows
        .filter((row) => year === null || row.academicYearId === year.id)
        .map((row) => ({ value: row.id, label: row.name }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
    [rows, year],
  );
}

export function LearnerFilters({
  view,
  onChange,
}: {
  view: LearnerView;
  onChange: (change: Partial<LearnerView>) => void;
}) {
  const t = useText();
  const classes = useClassesNow();
  return (
    <div className="grid grid-cols-2 items-end gap-3 xl:grid-cols-[2fr_1fr_1fr_1fr]">
      <Input
        type="search"
        containerClassName="col-span-2 xl:col-span-1"
        label={t("m13.learners.searchLabel")}
        placeholder={t("m13.learners.searchPlaceholder")}
        leading={<Search className="h-4 w-4" />}
        autoComplete="off"
        maxLength={100}
        value={view.search}
        onChange={(event) => onChange({ search: event.target.value })}
      />
      {classes.length > 1 && (
        <Select
          label={t("m13.learners.classFilter")}
          options={[{ value: "", label: t("m13.learners.allClasses") }, ...classes]}
          value={view.classGroupId}
          onChange={(event) => onChange({ classGroupId: event.target.value })}
        />
      )}
      <Select
        label={t("m13.learners.statusFilter")}
        options={[
          { value: "", label: t("m13.learners.allStatuses") },
          ...Object.entries(LEARNER_STATUS).map(([value, [key]]) => ({ value, label: t(key) })),
        ]}
        value={view.status}
        onChange={(event) => onChange({ status: event.target.value as LearnerStatus | "" })}
      />
      <Select
        label={t("m13.learners.sortLabel")}
        options={SORTS.map(([value, key]) => ({ value, label: t(key) }))}
        value={view.sort}
        onChange={(event) => onChange({ sort: event.target.value as LearnerSort })}
      />
    </div>
  );
}
