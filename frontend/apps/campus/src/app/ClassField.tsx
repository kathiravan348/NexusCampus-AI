import type { AcademicCalendar, ClassGroup, SubjectOffering } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useAllCalendars, useClassGroups } from "@nexus/services";
import { Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { currentYear } from "../modules/m01/calendarYears";
import { todayIn } from "../modules/m02/accessShared";
import { useRuntime } from "./TenantRuntime";

/** The value of "This year" in the list of years. */
const RUNNING = "";

export interface ClassChoices {
  /** The classes of the chosen year, in the order people count: Class 2 before Class 10. */
  readonly rows: readonly ClassGroup[];
  /** The one academic year of these classes, or `null` if there are several (an institution group) or none. */
  readonly yearId: string | null;
  /** Names of the other years that have classes, the newest first. */
  readonly otherYears: readonly string[];
  readonly year: string;
  readonly setYear: (year: string) => void;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly error: Error | null;
  readonly refetch: () => void;
}

/** Years that run today: one for each institution. */
function runningYears(calendars: readonly AcademicCalendar[], today: string): ReadonlySet<string> {
  const institutions = new Set(calendars.map((row) => row.institutionId));
  return new Set(
    [...institutions].flatMap((id) => {
      const own = calendars.filter((row) => row.institutionId === id);
      return currentYear(own, today)?.id ?? [];
    }),
  );
}

/**
 * Classes to choose from. After a few years a school has every class several times, so only those of the running year
 * are offered until someone asks for another year (NEX-914). `value` is the class chosen now: a link to a class of an
 * earlier year opens that year.
 */
export function useClassChoices(value = "", within?: ReadonlySet<string>): ClassChoices {
  const { timeZone } = useRuntime();
  const groups = useClassGroups();
  const calendars = useAllCalendars();
  const [chosen, setYear] = useState<string | null>(null);
  const today = todayIn(timeZone);
  const loading = (groups.isPending && !groups.data) || calendars.loading;

  const found = useMemo(() => {
    const all = (groups.data?.items ?? []).filter((row) => !within || within.has(row.id));
    const nameOf = new Map(calendars.rows.map((row) => [row.id, row.academicYear]));
    const running = runningYears(calendars.rows, today);
    // Without its calendar nobody can say that a class is of another year, so it stays in the list.
    const isRunning = (row: ClassGroup) =>
      running.has(row.academicYearId) || !nameOf.has(row.academicYearId);
    const others = all.filter((row) => !isRunning(row));
    const linked = others.find((row) => row.id === value);
    const year = chosen ?? (linked ? (nameOf.get(linked.academicYearId) ?? RUNNING) : RUNNING);
    const rows = all
      .filter((row) =>
        year === RUNNING
          ? isRunning(row)
          : !isRunning(row) && nameOf.get(row.academicYearId) === year,
      )
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const years = new Set(rows.map((row) => row.academicYearId));
    return {
      rows,
      year,
      yearId: years.size === 1 ? [...years][0]! : null,
      otherYears: [...new Set(others.map((row) => nameOf.get(row.academicYearId) ?? ""))].sort(
        (a, b) => b.localeCompare(a, undefined, { numeric: true }),
      ),
    };
  }, [groups.data?.items, calendars.rows, within, value, chosen, today]);

  return {
    ...found,
    setYear,
    loading,
    failed: groups.isError && !groups.data,
    error: groups.error,
    refetch: () => void groups.refetch(),
  };
}

/** Subjects taught in the classes on offer, or in the one chosen. */
export function offeringsOf(
  offerings: readonly SubjectOffering[] | undefined,
  rows: readonly ClassGroup[],
  classGroupId: string,
): readonly SubjectOffering[] {
  const classes = new Set(classGroupId === "" ? rows.map((row) => row.id) : [classGroupId]);
  return (offerings ?? []).filter((row) => classes.has(row.classGroupId));
}

export interface ClassFieldProps {
  readonly choices: ClassChoices;
  readonly label: string;
  readonly value: string;
  readonly onChange: (classGroupId: string) => void;
  /** Adds a choice for all classes with this text. */
  readonly allLabel?: string;
  readonly placeholder?: string;
  readonly className?: string;
  readonly containerClassName?: string;
}

/** Picks the academic year; not shown while there is only the running one. */
export function YearField({
  choices,
  className = "",
  onChange,
}: {
  readonly choices: ClassChoices;
  readonly className?: string;
  /** Called after a change: the class of one year does not exist in another. */
  readonly onChange?: () => void;
}) {
  const t = useText();
  if (choices.otherYears.length === 0) return null;
  return (
    <Select
      label={t("m15.subjects.academicYear")}
      className={className}
      containerClassName="w-full sm:w-44"
      value={choices.year}
      options={[
        { value: RUNNING, label: t("common.classField.thisYear") },
        ...choices.otherYears.map((year) => ({ value: year, label: year })),
      ]}
      onChange={(event) => {
        choices.setYear(event.target.value);
        onChange?.();
      }}
    />
  );
}

/** Picks a class; the year stands before it once there is more than one to choose from. */
export function ClassField({
  choices,
  label,
  value,
  onChange,
  allLabel,
  className = "",
  ...props
}: ClassFieldProps) {
  return (
    <>
      <YearField choices={choices} className={className} onChange={() => onChange("")} />
      <Select
        {...props}
        label={label}
        className={className}
        value={value}
        options={[
          ...(allLabel === undefined ? [] : [{ value: "", label: allLabel }]),
          ...choices.rows.map((row) => ({ value: row.id, label: row.name })),
        ]}
        onChange={(event) => onChange(event.target.value)}
      />
    </>
  );
}
