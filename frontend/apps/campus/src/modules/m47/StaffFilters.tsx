import {
  EmploymentStatusSchema,
  type EmploymentStatus,
  type StaffEmployment,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { Input, Select } from "@nexus/ui-core";
import { Search } from "lucide-react";
import { camel } from "../m38/SupportPlanList";

export interface StaffFilter {
  readonly search: string;
  readonly status: EmploymentStatus | "";
}

export const NO_FILTER: StaffFilter = { search: "", status: "" };

/** Finds staff by a part of the name or the employee number, and by status. */
export function matches(row: StaffEmployment, name: string, { search, status }: StaffFilter) {
  const asked = search.trim().toLocaleLowerCase();
  return (
    (status === "" || row.status === status) &&
    (asked === "" ||
      name.toLocaleLowerCase().includes(asked) ||
      row.employeeNumber.toLocaleLowerCase().includes(asked))
  );
}

/** Those who start or leave soon come first, then the others by name, and at the end who has left. */
export function inHrOrder(
  rows: readonly StaffEmployment[],
  nameOf: (row: StaffEmployment) => string,
): StaffEmployment[] {
  const rank = { onboarding: 0, on_notice: 0, active: 1, left: 2 } as const;
  return rows
    .map((row) => [row, nameOf(row)] as const)
    .sort(([a, x], [b, y]) => rank[a.status] - rank[b.status] || x.localeCompare(y))
    .map(([row]) => row);
}

export function StaffFilters({
  filter,
  onChange,
}: {
  readonly filter: StaffFilter;
  readonly onChange: (filter: StaffFilter) => void;
}) {
  const t = useText();
  return (
    <div className="grid items-end gap-3 sm:grid-cols-[2fr_1fr]">
      <Input
        type="search"
        label={t("m47.staff.search")}
        leading={<Search className="h-4 w-4" />}
        autoComplete="off"
        maxLength={100}
        value={filter.search}
        onChange={(event) => onChange({ ...filter, search: event.target.value })}
      />
      <Select
        label={t("m47.staff.statusFilter")}
        options={[
          { value: "", label: t("m47.staff.allStatuses") },
          ...EmploymentStatusSchema.options.map((value) => ({
            value,
            label: t(`m47.employmentStatus.${camel(value)}`),
          })),
        ]}
        value={filter.status}
        onChange={(event) =>
          onChange({ ...filter, status: event.target.value as EmploymentStatus | "" })
        }
      />
    </div>
  );
}
