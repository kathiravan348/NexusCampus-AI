import type { OnlineTestMode, OnlineTestStatus, ShowResults } from "@nexus/contracts";
import {
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  ApiRequestError,
  useMe,
  useOnlineTest,
  useStartAttempt,
  useTestAttempts,
} from "@nexus/services";
import { Badge, Button, Card, EmptyState, type BadgeProps } from "@nexus/ui-core";
import {
  Archive,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Eye,
  FilePenLine,
  Lock,
  type LucideIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { useRuntime } from "../../app/TenantRuntime";
import { AttemptList } from "./AttemptList";
import { ItemStatistics } from "./ItemStatistics";
import { TakeTest, useTestWindow } from "./TakeTest";

export interface OnlineTestViewProps {
  readonly testId: string;
  readonly spaceTitle?: string;
}

export const testModeKey: Record<OnlineTestMode, MessageKey> = {
  practice: "m33.mode.practice",
  graded: "m33.mode.graded",
  adaptive: "m33.mode.adaptive",
};

export const testStatusKey: Record<OnlineTestStatus, MessageKey> = {
  draft: "m33.status.draft",
  scheduled: "m33.status.scheduled",
  open: "m33.status.open",
  closed: "m33.status.closed",
  archived: "m33.status.archived",
};

export const testStatusIcon: Record<OnlineTestStatus, LucideIcon> = {
  draft: FilePenLine,
  scheduled: CalendarClock,
  open: CheckCircle2,
  closed: Lock,
  archived: Archive,
};

export const testStatusTone: Record<OnlineTestStatus, BadgeProps["tone"]> = {
  draft: "neutral",
  scheduled: "info",
  open: "success",
  closed: "neutral",
  archived: "neutral",
};

const showResultsKey: Record<ShowResults, MessageKey> = {
  immediately: "m33.showResults.immediately",
  after_close: "m33.showResults.afterClose",
  manual: "m33.showResults.manual",
};

export function OnlineTestView({ testId, spaceTitle }: OnlineTestViewProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const formatTime = (iso: string) => formatDateTime(iso, { locale: safeLocale, timeZone });
  const testQuery = useOnlineTest(testId);
  const me = useMe();

  const profiles = me.data?.roleProfiles ?? [];
  const activeProfiles = profiles.filter((profile) => profile.status === "active");
  const hasStaff = activeProfiles.some((profile) => profile.kind === "staff");
  const hasLearner = activeProfiles.some((profile) => profile.kind === "learner");
  const canManage = me.data?.permissions.includes("m33.test.manage") ?? false;
  const isStaff = hasStaff || (canManage && !hasLearner);
  const isLearnerOnly = hasLearner && !hasStaff;

  const attempts = useTestAttempts(isLearnerOnly ? testId : null);
  const start = useStartAttempt();
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const clientId = useRef<string | null>(null);
  const { online, now } = useTestWindow(testQuery.data?.opensAt, testQuery.data?.closesAt);

  const isNotFound =
    testQuery.isError &&
    testQuery.error instanceof ApiRequestError &&
    (testQuery.error.status === 404 || testQuery.error.error.code === "not_found");

  const test = testQuery.data;
  const StatusIcon = test ? testStatusIcon[test.status] : null;

  const active = attempts.data?.items.find((attempt) => attempt.status === "in_progress");
  const reason =
    !test ||
    test.status === "closed" ||
    test.status === "archived" ||
    now >= Date.parse(test.closesAt)
      ? "m33.take.closed"
      : test.status !== "open" || now < Date.parse(test.opensAt)
        ? "m33.take.notOpen"
        : test.attemptsAllowed !== null &&
            (attempts.data?.items.length ?? 0) >= test.attemptsAllowed
          ? "m33.take.exhausted"
          : null;

  function begin() {
    if (start.isPending) return;
    clientId.current ??= crypto.randomUUID();
    start.mutate(
      { testId, input: { clientId: clientId.current } },
      {
        onSuccess: (delivery) => {
          clientId.current = null;
          setAttemptId(delivery.attempt.id);
        },
        onError: () => {
          void attempts.refetch();
        },
      },
    );
  }

  return (
    <div className="space-y-4">
      <Link
        className="inline-flex items-center gap-1.5 rounded-xs text-body-sm font-medium text-brand-primary-text underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg-ground"
        to={{ search: "" }}
      >
        <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
        {t("m33.view.back")}
      </Link>

      {test && isLearnerOnly && attemptId ? (
        <TakeTest key={attemptId} attemptId={attemptId} title={test.title} testId={test.id} />
      ) : testQuery.isPending ? (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("common.loading")}
        </p>
      ) : isNotFound ? (
        <EmptyState title={t("m33.view.notFound")} description={t("m33.view.notFoundBody")} />
      ) : testQuery.isError && !test ? (
        <EmptyState
          tone="error"
          title={t("m33.view.error")}
          action={<Button onClick={() => void testQuery.refetch()}>{t("common.retry")}</Button>}
        />
      ) : test && StatusIcon ? (
        <div className="space-y-4">
          <Card headingAs="h2" title={<span className="break-words">{test.title}</span>}>
            {spaceTitle && (
              <p className="mb-2 break-words text-body-sm text-text-secondary">{spaceTitle}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Badge tone="neutral">{t(testModeKey[test.mode])}</Badge>
              <Badge tone={testStatusTone[test.status]}>
                <StatusIcon aria-hidden="true" className="size-4" />
                {t(testStatusKey[test.status])}
              </Badge>
              {test.proctored && (
                <Badge tone="warning">
                  <Eye aria-hidden="true" className="size-4" />
                  {t("m33.item.proctored")}
                </Badge>
              )}
            </div>

            {test.proctored && (
              <p className="mt-3 text-body-sm text-text-secondary">{t("m33.view.proctoredNote")}</p>
            )}

            {isLearnerOnly && attempts.data && (
              <div className="mt-3 space-y-2">
                {active ? (
                  <Button onClick={() => setAttemptId(active.id)}>{t("m33.take.resume")}</Button>
                ) : reason ? (
                  <p>{t(reason)}</p>
                ) : (
                  <>
                    <Button
                      disabled={!online || start.isPending}
                      aria-describedby={!online ? "m33-offline-start" : undefined}
                      onClick={begin}
                    >
                      {t("m33.take.start")}
                    </Button>
                    {!online && <p id="m33-offline-start">{t("m33.take.startOffline")}</p>}
                  </>
                )}
                {start.isError && <p role="alert">{t("m33.take.startError")}</p>}
              </div>
            )}

            <dl className="mt-4 grid gap-3 text-body-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="font-semibold text-text-secondary">{t("m33.view.opensLabel")}</dt>
                <dd className="text-text-primary">
                  <time dateTime={test.opensAt}>{formatTime(test.opensAt)}</time>
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-text-secondary">{t("m33.view.closesLabel")}</dt>
                <dd className="text-text-primary">
                  <time dateTime={test.closesAt}>{formatTime(test.closesAt)}</time>
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-text-secondary">{t("m33.view.timeLimit")}</dt>
                <dd className="text-text-primary">
                  {test.timeLimitMinutes === null
                    ? t("m33.view.noTimeLimit")
                    : t("m33.view.timeLimitMinutes", {
                        minutes: formatNumber(test.timeLimitMinutes, safeLocale),
                      })}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-text-secondary">
                  {t("m33.view.attemptsAllowed")}
                </dt>
                <dd className="text-text-primary">
                  {test.attemptsAllowed === null
                    ? t("m33.view.unlimited")
                    : formatNumber(test.attemptsAllowed, safeLocale)}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-text-secondary">{t("m33.view.passMark")}</dt>
                <dd className="text-text-primary">
                  {test.passMarkBps === null
                    ? t("m33.view.noPassMark")
                    : t("m33.view.percent", {
                        percent: formatNumber(test.passMarkBps / 100, safeLocale, {
                          maximumFractionDigits: 2,
                        }),
                      })}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-text-secondary">{t("m33.view.resultsRule")}</dt>
                <dd className="text-text-primary">{t(showResultsKey[test.showResults])}</dd>
              </div>
            </dl>
          </Card>

          <Card headingAs="h3" title={t("m33.sections.heading")}>
            <ol aria-label={t("m33.sections.heading")} className="space-y-2">
              {test.sections.map((section) => (
                <li
                  key={section.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default p-3"
                >
                  <span className="break-words font-medium text-text-primary">{section.title}</span>
                  <span className="text-body-sm text-text-secondary">
                    {section.pool !== null
                      ? t("m33.sections.fromPool", {
                          count: formatNumber(section.pool.itemCount, safeLocale),
                        })
                      : t("m33.sections.itemCount", { count: section.itemIds.length })}
                  </span>
                </li>
              ))}
            </ol>
          </Card>

          {me.isError && !me.data && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t("common.error")}
            </p>
          )}
          <AttemptList test={test} isStaff={isStaff} />
          {canManage && <ItemStatistics testId={test.id} />}
        </div>
      ) : null}
    </div>
  );
}
