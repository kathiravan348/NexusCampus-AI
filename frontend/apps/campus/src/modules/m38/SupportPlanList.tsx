import type { SupportPlan } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useLearners, usePeople } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";

/** snake_case enum value → camelCase key segment (message keys allow no underscores). */
type Camel<S extends string> = S extends `${infer H}_${infer T}`
  ? `${H}${Capitalize<Camel<T>>}`
  : S;
export function camel<S extends string>(value: S): Camel<S> {
  return value.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase()) as Camel<S>;
}

/** Learner display name; a numbered fallback when the viewer may not read the name. */
export function usePlanLearnerName() {
  const t = useText();
  const learners = useLearners();
  const people = usePeople();
  const names = new Map(people.data?.items.map((p) => [p.id, p.legalName]));
  const byId = new Map(learners.data?.items.map((l) => [l.id, names.get(l.personId)]));
  return (learnerId: string, index: number) =>
    byId.get(learnerId) ?? t("m38.list.learnerNumber", { number: index + 1 });
}

/** Calendar date in the viewer's locale (never shifted by a time zone). */
export function useCalendarDate() {
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return (date: string) => formatDate(date, { locale: safe });
}

export function SupportPlanList({
  plans,
  onOpen,
}: {
  plans: readonly SupportPlan[];
  onOpen: (planId: string) => void;
}) {
  const t = useText();
  const name = usePlanLearnerName();
  const date = useCalendarDate();
  if (plans.length === 0) return <EmptyState title={t("m38.list.empty")} />;
  return (
    <ul aria-label={t("m38.list.label")} className="space-y-3">
      {plans.map((plan, i) => (
        <li
          key={plan.id}
          className="flex flex-col gap-3 rounded-lg border border-border-default bg-bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0 space-y-1">
            <h2 id={`m38-plan-${plan.id}`} className="break-words font-semibold text-text-primary">
              {name(plan.learnerId, i)}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-body-sm text-text-secondary">
                {t(`m38.kind.${camel(plan.kind)}`)}
              </span>
              <Badge tone={plan.status === "active" ? "success" : "neutral"}>
                {t(`m38.status.${camel(plan.status)}`)}
              </Badge>
            </div>
            <p className="text-body-sm text-text-secondary">
              {t("m38.list.dates", { start: date(plan.startOn), review: date(plan.reviewOn) })}
            </p>
          </div>
          <Button
            variant="secondary"
            className="min-h-11 shrink-0"
            aria-describedby={`m38-plan-${plan.id}`}
            onClick={() => onOpen(plan.id)}
          >
            {t("m38.list.open")}
          </Button>
        </li>
      ))}
    </ul>
  );
}
