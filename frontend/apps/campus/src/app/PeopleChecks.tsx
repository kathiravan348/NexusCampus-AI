import type { Learner, LearnerFilter, Person, PersonFilter } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { personName, useNamesOfLearners, usePeopleByIds, usePeoplePage } from "@nexus/services";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { LearnerField, PersonField, PLAIN_LIST_MAX, useFirstLearners } from "./PersonField";

interface ChecksProps {
  readonly legend: string;
  readonly value: readonly string[];
  readonly onChange: (ids: string[]) => void;
  readonly error?: string;
  /** Most that can be chosen. */
  readonly max?: number;
  /** Shown when there is nobody to choose. */
  readonly empty?: string;
}

interface Row {
  readonly id: string;
  readonly label: string;
}

interface CheckListProps extends ChecksProps {
  readonly many: boolean;
  /** Everyone who can be chosen; only used when they are few. */
  readonly rows: readonly Row[];
  readonly chosen: readonly Row[];
  readonly loading: boolean;
  readonly failed: boolean;
  readonly finder: ReactNode;
}

function CheckList(props: CheckListProps) {
  const { legend, value, onChange, error, max = Infinity, many, rows, chosen, finder } = props;
  const t = useText();
  if (many) {
    return (
      <div className="space-y-2">
        {finder}
        {chosen.length > 0 && (
          <ul aria-label={legend} className="flex flex-wrap gap-2">
            {chosen.map(({ id, label }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-label={t("common.find.remove", { name: label })}
                  className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border-strong bg-bg-surface px-3 text-body-sm text-text-primary hover:bg-bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
                  onClick={() => onChange(value.filter((other) => other !== id))}
                >
                  <span className="min-w-0 break-words">{label}</span>
                  <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  const listed = new Set(rows.map((row) => row.id));
  if (props.empty && !props.loading && !props.failed && rows.length + chosen.length === 0) {
    return <p className="text-body-sm text-text-secondary">{props.empty}</p>;
  }
  const all = [...chosen.filter((row) => !listed.has(row.id)), ...rows];
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-body-sm font-medium text-text-primary">{legend}</legend>
      {props.loading && <p role="status">{t("common.loading")}</p>}
      {all.length > 0 && (
        <div className="grid max-h-60 grid-cols-1 gap-1 overflow-y-auto rounded-md border border-border-default p-2 sm:grid-cols-2">
          {all.map(({ id, label }) => {
            const checked = value.includes(id);
            return (
              <label
                key={id}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-body-sm text-text-primary hover:bg-bg-raised"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && value.length >= max}
                  onChange={() =>
                    onChange(checked ? value.filter((other) => other !== id) : [...value, id])
                  }
                />
                <span className="min-w-0 break-words">{label}</span>
              </label>
            );
          })}
        </div>
      )}
      {(error || props.failed) && (
        <p role="alert" className="text-body-sm text-danger-text">
          {error ?? t("common.find.failed")}
        </p>
      )}
    </fieldset>
  );
}

interface LearnerChecksProps extends ChecksProps {
  readonly filter?: LearnerFilter;
  readonly accept?: (learner: Learner) => boolean;
}

/** Chooses several learners: check boxes in a small institution, a field to find them in a large one. */
export function LearnerChecks({ filter, accept, ...props }: LearnerChecksProps) {
  const { query, rows, many } = useFirstLearners(filter);
  const listed = many ? [] : rows.filter((row) => accept?.(row) ?? true);
  const known = useNamesOfLearners([...listed.map((row) => row.id), ...props.value]);
  const { names, isUpdating } = known;
  const { value, onChange, max = Infinity } = props;
  return (
    <CheckList
      {...props}
      many={many}
      rows={listed.map((row) => ({ id: row.id, label: names.get(row.id) ?? row.learnerNumber }))}
      // One whom the viewer may not read stays chosen but is not shown.
      chosen={value
        .filter((id) => isUpdating || names.has(id))
        .map((id) => {
          const number = many ? known.learners.get(id)?.learnerNumber : undefined;
          return { id, label: [names.get(id) ?? "…", number].filter(Boolean).join(" · ") };
        })}
      loading={query.isLoading}
      failed={query.isError && !query.data}
      finder={
        <LearnerField
          label={props.legend}
          value=""
          disabled={value.length >= max}
          omit={new Set(value)}
          {...(filter ? { filter } : {})}
          {...(accept ? { accept } : {})}
          {...(props.error ? { error: props.error } : {})}
          onChange={(id) => id && onChange([...value, id])}
        />
      }
    />
  );
}

interface PersonChecksProps extends ChecksProps {
  readonly filter?: PersonFilter;
  readonly accept?: (person: Person) => boolean;
}

/** Chooses several people by person id. */
export function PersonChecks({ filter, accept, ...props }: PersonChecksProps) {
  const first = usePeoplePage({ sort: "name", ...filter, page: 1, pageSize: PLAIN_LIST_MAX });
  const many = (first.data?.total ?? 0) > PLAIN_LIST_MAX;
  const { byId: chosen, isUpdating } = usePeopleByIds(props.value);
  const { value, onChange, max = Infinity } = props;
  const label = (id: string) => {
    const person = chosen.get(id);
    return person ? personName(person) : "…";
  };
  return (
    <CheckList
      {...props}
      many={many}
      rows={(first.data?.items ?? [])
        .filter((row) => accept?.(row) ?? true)
        .map((row) => ({ id: row.id, label: personName(row) }))}
      chosen={value
        .filter((id) => isUpdating || chosen.has(id))
        .map((id) => ({ id, label: label(id) }))}
      loading={first.isLoading}
      failed={first.isError && !first.data}
      finder={
        <PersonField
          label={props.legend}
          value=""
          disabled={value.length >= max}
          omit={new Set(value)}
          {...(filter ? { filter } : {})}
          {...(accept ? { accept } : {})}
          {...(props.error ? { error: props.error } : {})}
          onChange={(id) => id && onChange([...value, id])}
        />
      }
    />
  );
}
