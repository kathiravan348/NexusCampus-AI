import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useProgramRequirements, usePrograms, useSubjects } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";

/** Credits (half steps allowed) in the viewer's locale. */
export function useCredits() {
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return (value: number) => formatNumber(value, safe, { maximumFractionDigits: 1 });
}

/** Subject "code — name" from M15; unknown subjects get a neutral label. */
export function useSubjectName() {
  const t = useText();
  const subjects = useSubjects();
  return (id: string) => {
    const subject = subjects.data?.items.find((row) => row.id === id);
    return subject ? `${subject.code} — ${subject.name}` : t("m42.subjects.unknown");
  };
}

/** Programme credit rules: category, credit system, credit range and the subjects that count. */
export function RequirementList() {
  const t = useText();
  const rules = useProgramRequirements();
  const programs = usePrograms();
  const credits = useCredits();
  const subjectName = useSubjectName();

  if (!rules.data || readFailed(rules))
    return <LoadState {...(rules.isError && { retry: rules.refetch })} />;
  if (rules.data.items.length === 0) return <EmptyState title={t("m42.requirements.empty")} />;

  return (
    <ul aria-label={t("m42.requirements.label")} className="space-y-3">
      {rules.data.items.map((rule) => (
        <li
          key={rule.id}
          className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
        >
          <div className="space-y-1">
            <h2 className="break-words font-semibold">{rule.name}</h2>
            <p className="break-words text-body-sm text-text-secondary">
              {programs.data?.items.find((row) => row.id === rule.programId)?.name ??
                t("m42.requirements.unknownProgram")}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{t(`m42.category.${camel(rule.category)}`)}</Badge>
              <span className="text-body-sm">
                {rule.maxCredits === null
                  ? t("m42.requirements.atLeast", {
                      min: credits(rule.minCredits),
                      system: t(`m42.creditSystem.${camel(rule.creditSystem)}`),
                    })
                  : t("m42.requirements.range", {
                      min: credits(rule.minCredits),
                      max: credits(rule.maxCredits),
                      system: t(`m42.creditSystem.${camel(rule.creditSystem)}`),
                    })}
              </span>
            </div>
          </div>
          {rule.subjectIds.length > 0 && (
            <ul className="list-disc ps-5 text-body-sm">
              {rule.subjectIds.map((id) => (
                <li key={id} className="break-words">
                  {subjectName(id)}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}
