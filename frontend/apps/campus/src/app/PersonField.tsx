import type { Learner, LearnerFilter, Person, PersonFilter } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  personName,
  useLearnerPage,
  useNamesOfLearners,
  usePeopleByIds,
  usePeoplePage,
  useNamesOfUsers,
  useUserPage,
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

interface PersonOption extends ComboboxOption {
  /** The name with the legal name, for a long list in which many share a first name. */
  readonly full?: string;
}

/** "Arun (Arun Kumar)" where someone goes by another name. */
const fullName = (person: Person) =>
  personName(person) === person.legalName
    ? person.legalName
    : `${personName(person)} (${person.legalName})`;

interface Lookup {
  readonly options: readonly PersonOption[];
  /** How many there are without any typed words. */
  readonly all: number;
  readonly total: number;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly valueLabel: string;
  /** Tells the chosen one apart from others with the same name. */
  readonly valueHint?: string | undefined;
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
  const { options, all, total, loading, failed, valueLabel, valueHint, onSearch } = lookup;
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
      options={options.map(({ full, ...option }) => ({ ...option, label: full ?? option.label }))}
      total={total}
      loading={loading}
      {...(failed ? { failed: t("common.find.failed") } : {})}
      valueLabel={valueLabel && valueHint ? `${valueLabel} · ${valueHint}` : valueLabel}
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
  /** Hides learners who do not fit. */
  readonly accept?: (learner: Learner) => boolean;
}

const everyLearner = (filter?: LearnerFilter) =>
  ({ sort: "name", ...filter, page: 1, pageSize: PLAIN_LIST_MAX }) as const;

/** The first learners by name and whether there are more than a plain list holds; shares its answer with the field. */
export function useFirstLearners(filter?: LearnerFilter, enabled = true) {
  const query = useLearnerPage(everyLearner(filter), enabled);
  const many = (query.data?.total ?? 0) > PLAIN_LIST_MAX;
  return { query, rows: query.data?.items ?? [], many };
}

/**
 * The learner a form starts with. In a small list the first one is chosen, as in any drop-down; among many nobody is,
 * so that no form is sent for a stranger. Use the same `filter` as the field.
 */
export function useStartLearner(chosen: string, filter?: LearnerFilter, enabled = true): string {
  const { rows, many } = useFirstLearners(filter, enabled);
  return chosen !== "" || many ? chosen : (rows[0]?.id ?? "");
}

/** Loads the field's first list early, for a form that must also open without a network. */
export function useLearnersReady(enabled = true, filter?: LearnerFilter) {
  const { rows } = useFirstLearners(filter, enabled);
  useNamesOfLearners(
    rows.map((row) => row.id),
    enabled,
  );
}

/** Finds one learner: a drop-down in a small institution, typing in a large one. */
export function LearnerField({ onChange, filter, omit, accept, ...field }: LearnerFieldProps) {
  const [text, setText] = useState("");
  const search = useSettled(text.trim());
  const wanted = everyLearner(filter);
  const everyone = useLearnerPage(wanted);
  const typed = useLearnerPage({ ...wanted, search }, search !== "");
  // The last rows stay until the answer to the typed words is there.
  const page = search !== "" && (typed.data || typed.isError) ? typed : everyone;
  const found = page.data?.items ?? [];
  const rows = found.filter((row) => !omit?.has(row.id) && (accept?.(row) ?? true));
  const { names, people, isUpdating } = useNamesOfLearners(found.map((row) => row.id));
  // The chosen one is often in the list already; only one who is not is asked for.
  const chosen = useNamesOfLearners(
    found.some((row) => row.id === field.value) ? [] : [field.value],
  );
  return (
    <FindField
      {...field}
      lookup={{
        options: rows.map((row) => {
          const person = people.get(row.personId);
          return {
            value: row.id,
            label: names.get(row.id) ?? (isUpdating ? "…" : row.learnerNumber),
            hint: row.learnerNumber,
            ...(person ? { full: fullName(person) } : {}),
          };
        }),
        all: everyone.data?.total ?? 0,
        total: page.data?.total ?? 0,
        loading: everyone.isFetching || typed.isFetching || isUpdating || search !== text.trim(),
        failed: page.isError,
        valueLabel: names.get(field.value) ?? chosen.names.get(field.value) ?? "",
        valueHint: (found.find((row) => row.id === field.value) ?? chosen.learners.get(field.value))
          ?.learnerNumber,
        onSearch: setText,
      }}
      onChange={(id) =>
        onChange(id, rows.find((row) => row.id === id) ?? chosen.learners.get(id) ?? null)
      }
    />
  );
}

export interface PersonFieldProps extends FieldProps {
  /** `value` and the first argument are person ids. */
  readonly onChange: (personId: string, person: Person | null) => void;
  readonly filter?: PersonFilter;
  readonly omit?: ReadonlySet<string>;
  /** Hides people who do not fit, e.g. those without an email address. */
  readonly accept?: (person: Person) => boolean;
  /** What tells two people with the same name apart; else the legal name. */
  readonly hint?: (person: Person) => string;
}

/** Finds one person, e.g. a colleague with `filter={{ kind: "staff" }}`. */
export function PersonField({ onChange, filter, omit, accept, hint, ...field }: PersonFieldProps) {
  const [text, setText] = useState("");
  const search = useSettled(text.trim());
  const wanted = { sort: "name", ...filter, page: 1, pageSize: PLAIN_LIST_MAX } as const;
  const everyone = usePeoplePage(wanted);
  const typed = usePeoplePage({ ...wanted, search }, search !== "");
  // The last rows stay until the answer to the typed words is there.
  const page = search !== "" && (typed.data || typed.isError) ? typed : everyone;
  const rows = (page.data?.items ?? []).filter(
    (row) => !omit?.has(row.id) && (accept?.(row) ?? true),
  );
  const chosen = usePeopleByIds([field.value]).byId.get(field.value);
  return (
    <FindField
      {...field}
      lookup={{
        options: rows.map((row) => ({
          value: row.id,
          label: personName(row),
          hint: hint?.(row) || (row.preferredName ? row.legalName : undefined),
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

/** Finds one account by the name or email of its person; `value` is the user id. */
export function UserField({ onChange, ...field }: FieldProps & { onChange: (id: string) => void }) {
  const [text, setText] = useState("");
  const search = useSettled(text.trim());
  const enabled = !field.disabled;
  const wanted = { sort: "name", page: 1, pageSize: PLAIN_LIST_MAX } as const;
  const everyone = useUserPage(wanted, enabled);
  const typed = useUserPage({ ...wanted, search }, enabled && search !== "");
  const page = search !== "" && (typed.data || typed.isError) ? typed : everyone;
  const rows = page.data?.items ?? [];
  const names = usePeopleByIds(rows.map((row) => row.personId));
  const chosen = useNamesOfUsers([field.value]);
  return (
    <FindField
      {...field}
      lookup={{
        options: rows.map((row) => {
          const person = names.byId.get(row.personId);
          return { value: row.id, label: person ? personName(person) : row.email, hint: row.email };
        }),
        all: everyone.data?.total ?? 0,
        total: page.data?.total ?? 0,
        loading: everyone.isFetching || typed.isFetching || search !== text.trim(),
        failed: page.isError,
        valueLabel: chosen.get(field.value) ?? "",
        onSearch: setText,
      }}
      onChange={onChange}
    />
  );
}
