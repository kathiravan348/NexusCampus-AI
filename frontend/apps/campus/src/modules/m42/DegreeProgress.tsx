import { formatDate, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useDegreeAudits, usePathAdvice, useProgramRequirements, useTheses } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LearnerPicker, LoadState, readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { AdviceReviewButton } from "./AdviceReviewButton";
import { useCanDecide } from "./RegistrationWindows";
import { useCredits, useSubjectName } from "./RequirementList";

const card = "space-y-2 rounded-md border border-border-default p-3";
const STAGE_TONE = {
  proposal: "neutral",
  in_progress: "info",
  submitted: "info",
  under_examination: "warning",
  revisions: "warning",
  accepted: "success",
  withdrawn: "neutral",
} as const;

/** One learner's degree audit, thesis supervision and AI path advice (reviewed by an advisor, A-4). */
export function DegreeProgress() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const day = useCalendarDate();
  const credits = useCredits();
  const subjectName = useSubjectName();
  const staffName = useStaffName();
  const audits = useDegreeAudits();
  const theses = useTheses();
  const advice = usePathAdvice();
  const canReview = useCanDecide();
  const rules = useProgramRequirements();
  const queries = [audits, theses, advice];

  if (queries.some(readFailed))
    return <LoadState retry={() => queries.forEach((query) => void query.refetch())} />;
  if (!audits.data || !theses.data || !advice.data) return <LoadState />;
  const ids = [
    ...new Set(
      [...audits.data.items, ...theses.data.items, ...advice.data.items].map(
        (row) => row.learnerId,
      ),
    ),
  ];
  if (ids.length === 0) return <EmptyState title={t("m42.learners.empty")} />;
  const ruleName = (id: string) =>
    rules.data?.items.find((row) => row.id === id)?.name ?? t("m42.requirements.unknown");

  return (
    <LearnerPicker ids={ids}>
      {(learnerId) => {
        const ownAudits = audits.data.items.filter((row) => row.learnerId === learnerId);
        const ownTheses = theses.data.items.filter((row) => row.learnerId === learnerId);
        const ownAdvice = advice.data.items.filter((row) => row.learnerId === learnerId);
        return (
          <div className="space-y-6">
            <section className="space-y-2">
              <h2 className="text-section-title font-semibold">{t("m42.audit.title")}</h2>
              {ownAudits.length === 0 && <p>{t("m42.audit.empty")}</p>}
              {ownAudits.map((audit) => (
                <article key={audit.id} className={card}>
                  <p className="font-semibold">
                    {t("m42.audit.credits", {
                      earned: credits(audit.creditsEarned),
                      required: credits(audit.creditsRequired),
                    })}
                  </p>
                  {audit.gpa !== null && (
                    <p>
                      {t("m42.audit.gpa", {
                        gpa: formatNumber(audit.gpa, safe, { maximumFractionDigits: 2 }),
                        scale: audit.gpaScale,
                      })}
                    </p>
                  )}
                  <ul className="space-y-1">
                    {audit.requirements.map((item) => (
                      <li key={item.requirementId} className="flex flex-wrap items-center gap-2">
                        <span className="break-words">{ruleName(item.requirementId)}</span>
                        <span className="text-body-sm text-text-secondary">
                          {t("m42.audit.ruleCredits", {
                            earned: credits(item.creditsEarned),
                            required: credits(item.creditsRequired),
                          })}
                        </span>
                        <Badge tone={item.satisfied ? "success" : "warning"}>
                          {t(item.satisfied ? "m42.audit.met" : "m42.audit.notMet")}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                  <p className="font-semibold">
                    {t(audit.eligibleToGraduate ? "m42.audit.eligible" : "m42.audit.notEligible")}
                  </p>
                  <p className="text-body-sm text-text-secondary">
                    {t("m42.audit.computed", {
                      date: formatDate(audit.computedAt, { locale: safe, timeZone }),
                    })}
                  </p>
                </article>
              ))}
            </section>
            <section className="space-y-2">
              <h2 className="text-section-title font-semibold">{t("m42.theses.title")}</h2>
              {ownTheses.length === 0 && <p>{t("m42.theses.empty")}</p>}
              {ownTheses.map((thesis) => (
                <article key={thesis.id} className={card}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-words font-semibold">{thesis.title}</span>
                    <Badge tone={STAGE_TONE[thesis.stage]}>
                      {t(`m42.thesisStage.${camel(thesis.stage)}`)}
                    </Badge>
                  </div>
                  <p className="break-words text-body-sm">
                    {t("m42.theses.supervisors", {
                      names: [...new Set(thesis.supervisorStaffProfileIds.map(staffName))].join(
                        ", ",
                      ),
                    })}
                  </p>
                  {thesis.externalExaminerName && (
                    <p className="break-words text-body-sm">
                      {t("m42.theses.examiner", { name: thesis.externalExaminerName })}
                    </p>
                  )}
                  <ul className="list-disc ps-5 text-body-sm">
                    {thesis.milestones.map((milestone) => (
                      <li key={milestone.name} className="break-words">
                        {milestone.completedOn
                          ? t("m42.theses.done", {
                              name: milestone.name,
                              date: day(milestone.completedOn),
                            })
                          : t("m42.theses.due", {
                              name: milestone.name,
                              date: day(milestone.dueOn),
                            })}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </section>
            <section className="space-y-2">
              <h2 className="text-section-title font-semibold">{t("m42.advice.title")}</h2>
              <p className="text-body-sm text-text-secondary">{t("m42.advice.note")}</p>
              {ownAdvice.length === 0 && <p>{t("m42.advice.empty")}</p>}
              {ownAdvice.map((row) => (
                <article key={row.id} className={card}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="info">{t("m42.advice.ai")}</Badge>
                    <span className="text-body-sm text-text-secondary">
                      {row.reviewedAt
                        ? t("m42.advice.reviewed", {
                            date: formatDate(row.reviewedAt, { locale: safe, timeZone }),
                          })
                        : t("m42.advice.draft")}
                    </span>
                  </div>
                  <ul className="space-y-1">
                    {row.suggestions.map((suggestion) => (
                      <li key={suggestion.subjectId}>
                        <p className="break-words font-semibold">
                          {subjectName(suggestion.subjectId)}
                        </p>
                        <p className="break-words text-body-sm">{suggestion.reason}</p>
                      </li>
                    ))}
                  </ul>
                  {row.warnings.length > 0 && (
                    <ul aria-label={t("m42.advice.warnings")} className="list-disc ps-5">
                      {row.warnings.map((warning) => (
                        <li key={warning} className="break-words text-body-sm">
                          {warning}
                        </li>
                      ))}
                    </ul>
                  )}
                  {canReview && row.status === "draft" && <AdviceReviewButton adviceId={row.id} />}
                </article>
              ))}
            </section>
          </div>
        );
      }}
    </LearnerPicker>
  );
}
