import type { Assignment } from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useMe, type useSaveSubmission } from "@nexus/services";
import { Card } from "@nexus/ui-core";
import { Link } from "react-router";
import { useRuntime } from "../../app/TenantRuntime";
import { SubmissionForm } from "./SubmissionForm";
import { SubmissionList } from "./SubmissionList";

interface Props {
  assignment: Assignment;
  save: ReturnType<typeof useSaveSubmission>;
}

export function AssignmentView({ assignment, save }: Props) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const date = (at: string) => formatDateTime(at, { locale: safeLocale, timeZone });
  const me = useMe();
  const profiles = me.data?.roleProfiles.filter((p) => p.status === "active");
  const staff =
    profiles?.some((p) => p.kind === "staff") ||
    me.data?.permissions.includes("m32.assignment.manage");
  const learner = profiles?.some((p) => p.kind === "learner");
  return (
    <div className="space-y-4">
      <Link className="underline" to={{ search: "" }}>
        {t("m32.item.back")}
      </Link>
      <Card headingAs="h2" title={<span className="break-words">{assignment.title}</span>}>
        <p className="whitespace-pre-wrap break-words">{assignment.instructions}</p>
        <ul className="mt-3 space-y-1 text-body-sm text-text-secondary">
          <li>{t("m32.item.opens", { time: date(assignment.openAt) })}</li>
          <li>{t("m32.item.due", { time: date(assignment.dueAt) })}</li>
          {assignment.lateUntil && (
            <li>{t("m32.item.lateUntil", { time: date(assignment.lateUntil) })}</li>
          )}
          <li>
            {assignment.maxMarks === null
              ? t("m32.item.feedbackOnly")
              : t("m32.item.marks", { marks: formatNumber(assignment.maxMarks, safeLocale) })}
          </li>
        </ul>
        <h3 className="mt-3 font-semibold">{t("m32.item.kinds")}</h3>
        <ul className="flex flex-wrap gap-3">
          {assignment.submissionKinds.map((kind) => (
            <li key={kind}>{t(`m32.kind.${kind}`)}</li>
          ))}
        </ul>
      </Card>
      {me.isError && !me.data && <p role="alert">{t("common.error")}</p>}
      {staff ? (
        <SubmissionList assignmentId={assignment.id} />
      ) : learner ? (
        <SubmissionForm assignment={assignment} save={save} />
      ) : null}
    </div>
  );
}
