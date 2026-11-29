import type { ProctoringSession } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useProctoringFlags } from "@nexus/services";
import { Badge, Button, Card } from "@nexus/ui-core";
import { CheckCircle2, Clock, Timer } from "lucide-react";
import { Link } from "react-router";
import { useRuntime } from "../../app/TenantRuntime";
import { identityKey } from "./IdentityDecision";

const statuses = {
  waiting: { key: "m34.sessionStatus.waiting", icon: Clock },
  in_progress: { key: "m34.sessionStatus.inProgress", icon: Timer },
  ended: { key: "m34.sessionStatus.ended", icon: CheckCircle2 },
} as const;

export function SessionList({ session, learner }: { session: ProctoringSession; learner: string }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const options = { locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale, timeZone };
  const flags = useProctoringFlags(session.id);
  const status = statuses[session.status];
  const Icon = status.icon;

  return (
    <li className="min-w-0">
      <Card
        headingAs="h3"
        title={
          <Link
            className="break-words rounded-xs text-brand-primary-text underline focus-visible:ring-2 focus-visible:ring-brand-primary"
            to={{ search: new URLSearchParams({ session: session.id }).toString() }}
          >
            {learner}
          </Link>
        }
      >
        <Badge tone="neutral">
          <Icon aria-hidden="true" className="size-4" />
          {t(status.key)}
        </Badge>
        <div className="mt-2 space-y-1 text-body-sm text-text-secondary">
          <p>
            {session.startedAt ? (
              <time dateTime={session.startedAt}>
                {t("m34.session.started", { time: formatDateTime(session.startedAt, options) })}
              </time>
            ) : (
              t("m34.session.notStarted")
            )}
          </p>
          <p>
            {session.endedAt ? (
              <time dateTime={session.endedAt}>
                {t("m34.session.ended", { time: formatDateTime(session.endedAt, options) })}
              </time>
            ) : (
              t("m34.session.notEnded")
            )}
          </p>
          <p>{t("m34.session.identity", { status: t(identityKey[session.identityResult]) })}</p>
          {flags.data ? (
            <p>
              {t("m34.session.pendingFlags", {
                count: flags.data.items.filter((flag) => flag.review === "pending").length,
              })}
            </p>
          ) : flags.isError ? (
            <div>
              <p>{t("m34.flags.error")}</p>
              <Button onClick={() => void flags.refetch()}>{t("common.retry")}</Button>
            </div>
          ) : (
            <p role="status">{t("common.loading")}</p>
          )}
        </div>
      </Card>
    </li>
  );
}
