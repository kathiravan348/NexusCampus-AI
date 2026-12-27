import type { Learner, LearnerFilter, Person, PersonFilter } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  personName,
  useLearnerPage,
  useNamesOfLearners,
  usePeopleByIds,
  usePeoplePage,
} from "@nexus/services";
import { Combobox, Select, type ComboboxOption } from "@nexus/ui-core";
import { useState, type ReactNode } from "react";
import { useSettled } from "./useSettled";

/** Up to so many people a plain drop-down is quicker than typing, above all on a phone. */
export const PLAIN_LIST_MAX = 50;

interface FieldProps {
  readonly id?: string;
  readonly label: ReactNode;
  readonly description?: ReactNode;
  readonly error?: string;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly placeholder?: string;
  /** Adds a choice for nobody with this text. */
  readonly noneLabel?: string;
  readonly className?: string;
  readonly containerClassName?: string;
  readonly value: string;
}

interface Lookup {
  readonly options: readonly ComboboxOption[];
  /** How many there are without any typed words. */
  readonly all: number;
  readonly total: number;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly valueLabel: string;
  readonly onSearch: (text: string) => void;
}

/** In a plain list the number stands only beside names that occur twice. */
function plainOptions(options: readonly ComboboxOption[]) {
  const times = new Map<string, number>();
  for (const { label } of options) times.set(label, (times.get(label) ?? 0) + 1);
  return options.map(({ value, label, hint }) => ({
    value,
    label: hint && hint !== label && times.get(label)! > 1 ? `${label} · ${hint}` : label,
  }));
}

function FindField({
  lookup,
  onChange,
  noneLabel,
  ...field
}: FieldProps & { lookup: Lookup; onChange: (value: string) => void }) {
  const t = useText();
  const { options, all, total, loading, failed, valueLabel, onSearch } = lookup;
  const none = noneLabel === undefined ? [] : [{ value: "", label: noneLabel }];
  if (all <= PLAIN_LIST_MAX) {
    const { placeholder = t("common.selectOption"), error, ...rest } = field;
    const known = plainOptions(options);
    // The chosen one may have left the list, e.g. a learner who has since moved away.
    const missing = field.value !== "" && !known.some((row) => row.value === field.value);
    const chosen = missing && valueLabel ? [{ value: field.value, label: valueLabel }] : [];
    const problem = error ?? (failed ? t("common.find.failed") : undefined);
    return (
      <Select
        {...rest}
        {...(noneLabel === undefined ? { placeholder } : {})}
        {...(problem ? { error: problem } : {})}
        options={[...none, ...chosen, ...known]}
        aria-busy={loading}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  return (
    <Combobox
      {...field}
      placeholder={field.placeholder ?? noneLabel ?? t("common.find.placeholder")}
      options={options}
      total={total}
      loading={loading}
      {...(failed ? { failed: t("common.find.failed") } : {})}
      valueLabel={valueLabel}
      onChange={onChange}
      onSearch={onSearch}
    />
  );
}

export interface LearnerFieldProps extends FieldProps {
  /** `value` and the first argument are learner ids; `null` when the field was emptied. */
  readonly onChange: (learnerId: string, learner: Learner | null) => void;
  readonly filter?: LearnerFilter;
  /** Learners that cannot be chosen, e.g. those who are already in the group. */
  readonly omit?: ReadonlySet<string>;
}

/** Finds one learner: a drop-down in a small institution, typing in a large one. */
export function LearnerField({ onChange, filter, omit, ...field }: LearnerFieldProps) {
  const [text, setText] = useState("");
  const search = useSettled(text.trim());
  const wanted = { sort: "name", ...filter, page: 1, pageSize: PLAIN_LIST_MAX } as const;
  const everyone = useLearnerPage(wanted);
  const typed = useLearnerPage({ ...wanted, search }, search !== "");
  // The last rows stay until the answer to the typed words is there.
  const page = search !== "" && (typed.data || typed.isError) ? typed : everyone;
  const rows = (page.data?.items ?? []).filter((row) => !omit?.has(row.id));
  const { names, learners, isUpdating } = useNamesOfLearners([
    ...rows.map((r) => r.id),
    field.value,
  ]);
  return (
    <FindField
      {...field}
      lookup={{
        options: rows.map((row) => ({
          value: row.id,
          label: names.get(row.id) ?? (isUpdating ? "…" : row.learnerNumber),
          hint: row.learnerNumber,
        })),
        all: everyone.data?.total ?? 0,
        total: page.data?.total ?? 0,
        loading: everyone.isFetching || typed.isFetching || isUpdating || search !== text.trim(),
        failed: page.isError,
        valueLabel: names.get(field.value) ?? "",
        onSearch: setText,
      }}
      onChange={(id) => onChange(id, rows.find((row) => row.id === id) ?? learners.get(id) ?? null)}
    />
  );
}

export interface PersonFieldProps extends FieldProps {
  /** `value` and the first argument are person ids. */
  readonly onChange: (personId: string, person: Person | null) => void;
  readonly filter?: PersonFilter;
  readonly omit?: ReadonlySet<string>;
}

/** Finds one person, e.g. a colleague with `filter={{ kind: "staff" }}`. */
export function PersonField({ onChange, filter, omit, ...field }: PersonFieldProps) {
  const [text, setText] = useState("");
  const search = useSettled(text.trim());
  const wanted = { sort: "name", ...filter, page: 1, pageSize: PLAIN_LIST_MAX } as const;
  const everyone = usePeoplePage(wanted);
  const typed = usePeoplePage({ ...wanted, search }, search !== "");
  // The last rows stay until the answer to the typed words is there.
  const page = search !== "" && (typed.data || typed.isError) ? typed : everyone;
  const rows = (page.data?.items ?? []).filter((row) => !omit?.has(row.id));
  const chosen = usePeopleByIds([field.value]).byId.get(field.value);
  return (
    <FindField
      {...field}
      lookup={{
        options: rows.map((row) => ({
          value: row.id,
          label: personName(row),
          ...(row.preferredName ? { hint: row.legalName } : {}),
        })),
        all: everyone.data?.total ?? 0,
        total: page.data?.total ?? 0,
        loading: everyone.isFetching || typed.isFetching || search !== text.trim(),
        failed: page.isError,
        valueLabel: chosen ? personName(chosen) : "",
        onSearch: setText,
      }}
      onChange={(id) => onChange(id, rows.find((row) => row.id === id) ?? null)}
    />
  );
}
