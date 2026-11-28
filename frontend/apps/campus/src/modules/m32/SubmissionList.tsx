import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useAssignmentSubmissions, useLearners, usePeople } from "@nexus/services";
import { Badge, Card } from "@nexus/ui-core";
import { Clock, FilePenLine, RotateCcw, Send, Undo2 } from "lucide-react";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";

export const submissionStatusKeys = {
  draft: "m32.status.draft",
  submitted: "m32.status.submitted",
  late: "m32.status.late",
  returned: "m32.status.returned",
  resubmission_requested: "m32.status.resubmissionRequested",
} as const;

const icons = {
  draft: FilePenLine,
  submitted: Send,
  late: Clock,
  returned: Undo2,
  resubmission_requested: RotateCcw,
};

export function SubmissionList({ assignmentId }: { assignmentId: string }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const submissions = useAssignmentSubmissions(assignmentId);
  const learners = useLearners();
  const people = usePeople();
  return (
    <Card headingAs="h3" title={t("m32.list.submissions")}>
      <LastSynced updatedAt={submissions.dataUpdatedAt} />
      {!submissions.data ? (
        <p role="status">{t(submissions.isError ? "common.error" : "common.loading")}</p>
      ) : submissions.data.items.length === 0 ? (
        <p>{t("m32.list.noSubmissions")}</p>
      ) : (
        <ul className="space-y-2">
          {submissions.data.items.map((row) => {
            const learner = learners.data?.items.find((l) => l.id === row.learnerId);
            const person = people.data?.items.find((p) => p.id === learner?.personId);
            const Icon = icons[row.status];
            return (
              <li
                key={row.id}
                className="flex flex-wrap items-center gap-3 rounded-md border border-border-default p-3"
              >
                <span className="break-words font-medium">
                  {person?.legalName || row.learnerId}
                </span>
                <Badge tone="info">
                  <Icon className="size-4" aria-hidden="true" />
                  {t(submissionStatusKeys[row.status])}
                </Badge>
                <span>
                  {t("m32.list.attempt", { number: formatNumber(row.attempt, safeLocale) })}
                </span>
                {row.submittedAt && (
                  <time dateTime={row.submittedAt}>
                    {t("m32.list.submittedAt", {
                      time: formatDateTime(row.submittedAt, { locale: safeLocale, timeZone }),
                    })}
                  </time>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
