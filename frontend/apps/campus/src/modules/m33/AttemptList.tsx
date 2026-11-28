import type { OnlineTest, TestAttempt, TestAttemptStatus } from "@nexus/contracts";
import {
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useLearners, usePeople, useTestAttempts } from "@nexus/services";
import { Badge, Button, Card, EmptyState, type BadgeProps } from "@nexus/ui-core";
import { CheckCircle2, ClipboardCheck, Clock, Send, Timer, type LucideIcon } from "lucide-react";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";

export interface AttemptListProps {
  readonly test: OnlineTest;
  readonly isStaff: boolean;
}

const attemptStatusKey: Record<TestAttemptStatus, MessageKey> = {
  in_progress: "m33.attemptStatus.inProgress",
  submitted: "m33.attemptStatus.submitted",
  auto_submitted: "m33.attemptStatus.autoSubmitted",
  marked: "m33.attemptStatus.marked",
  released: "m33.attemptStatus.released",
};

const attemptStatusIcon: Record<TestAttemptStatus, LucideIcon> = {
  in_progress: Clock,
  submitted: Send,
  auto_submitted: Timer,
  marked: ClipboardCheck,
  released: CheckCircle2,
};

const attemptStatusTone: Record<TestAttemptStatus, BadgeProps["tone"]> = {
  in_progress: "warning",
  submitted: "info",
  auto_submitted: "info",
  marked: "brand",
  released: "success",
};

function canShowScore(attempt: TestAttempt, test: OnlineTest, isStaff: boolean): boolean {
  if (attempt.scorePoints === null) return false;
  if (isStaff || attempt.status === "released") return true;
  return (
    test.showResults === "immediately" ||
    (test.showResults === "after_close" && test.status === "closed")
  );
}

function formatPoints(value: number, locale: string): string {
  return formatNumber(value === 0 ? 0 : value, locale, { maximumFractionDigits: 2 });
}

interface AttemptRowsProps {
  readonly rows: readonly TestAttempt[];
  readonly test: OnlineTest;
  readonly isStaff: boolean;
  readonly learnerName?: (learnerId: string) => string;
}

function AttemptRows({ rows, test, isStaff, learnerName }: AttemptRowsProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const formatTime = (iso: string) => formatDateTime(iso, { locale: safeLocale, timeZone });

  return (
    <ul className="mt-3 space-y-2">
      {rows.map((row) => {
        const Icon = attemptStatusIcon[row.status];
        const scoreText =
          canShowScore(row, test, isStaff) && row.scorePoints !== null
            ? t("m33.attempts.scoreValue", {
                score: formatPoints(row.scorePoints, safeLocale),
                max: formatPoints(row.maxPoints, safeLocale),
              })
            : t("m33.attempts.notReleased");

        return (
          <li
            key={row.id}
            className="space-y-2 rounded-md border border-border-default bg-bg-surface p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              {isStaff && learnerName && (
                <span className="break-words font-semibold text-text-primary">
                  {learnerName(row.learnerId)}
                </span>
              )}
              <span className="text-body-sm font-medium text-text-primary">
                {t("m33.attempts.number", { number: formatNumber(row.attemptNumber, safeLocale) })}
              </span>
              <Badge tone={attemptStatusTone[row.status]}>
                <Icon aria-hidden="true" className="size-4" />
                {t(attemptStatusKey[row.status])}
              </Badge>
              <span className="text-number-sm font-medium tabular-nums text-text-primary">
                {t("m33.attempts.score", { score: scoreText })}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-text-secondary">
              <time dateTime={row.startedAt}>
                {t("m33.attempts.started", { time: formatTime(row.startedAt) })}
              </time>
              {row.submittedAt ? (
                <time dateTime={row.submittedAt}>
                  {t("m33.attempts.submitted", { time: formatTime(row.submittedAt) })}
                </time>
              ) : (
                <span>{t("m33.attempts.notSubmitted")}</span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function StaffAttemptRows({
  rows,
  test,
}: {
  readonly rows: readonly TestAttempt[];
  readonly test: OnlineTest;
}) {
  const learners = useLearners();
  const people = usePeople();
  const personNameById = new Map(
    (people.data?.items ?? []).map((person) => [person.id, person.legalName]),
  );
  const nameByLearnerId = new Map(
    (learners.data?.items ?? []).map((learner) => [
      learner.id,
      personNameById.get(learner.personId) ?? learner.id,
    ]),
  );
  return (
    <AttemptRows
      rows={rows}
      test={test}
      isStaff
      learnerName={(learnerId) => nameByLearnerId.get(learnerId) ?? learnerId}
    />
  );
}

export function AttemptList({ test, isStaff }: AttemptListProps) {
  const t = useText();
  const attempts = useTestAttempts(test.id);
  const rows = attempts.data?.items ?? [];

  return (
    <Card headingAs="h3" title={t("m33.attempts.heading")}>
      <LastSynced updatedAt={attempts.dataUpdatedAt} />
      {attempts.isPending ? (
        <p role="status" className="mt-2 text-body-sm text-text-secondary">
          {t("common.loading")}
        </p>
      ) : attempts.isError && !attempts.data ? (
        <EmptyState
          tone="error"
          title={t("m33.attempts.error")}
          action={<Button onClick={() => void attempts.refetch()}>{t("common.retry")}</Button>}
        />
      ) : rows.length === 0 ? (
        <p className="mt-2 text-body-sm text-text-secondary">{t("m33.attempts.empty")}</p>
      ) : isStaff ? (
        <StaffAttemptRows rows={rows} test={test} />
      ) : (
        <AttemptRows rows={rows} test={test} isStaff={false} />
      )}
    </Card>
  );
}
