import type { TutorMessage } from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { ApiRequestError, useTutorMessages, useTutorSessions } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed, useLearnerName } from "./MasteryList";

type Citation = Extract<TutorMessage, { role: "tutor" }>["sources"][number];

function citationTitle(source: Citation) {
  if ("title" in source && typeof source.title === "string") return source.title;
  if ("label" in source && typeof source.label === "string") return source.label;
  if ("route" in source && typeof source.route === "string") return source.route;
  if ("moduleId" in source && typeof source.moduleId === "string") return source.moduleId;
  return undefined;
}

function Transcript({ id }: { id: string }) {
  const query = useTutorMessages(id);
  const t = useText();
  if (query.error instanceof ApiRequestError && [403, 404].includes(query.error.status))
    return <p role="status">{t("m35.sessions.private")}</p>;
  if (!query.data || readFailed(query))
    return <LoadState {...(query.isError && { retry: query.refetch })} />;
  if (!query.data.items.length) return <EmptyState title={t("m35.sessions.noMessages")} />;
  return (
    <ol className="space-y-3">
      {[...query.data.items]
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
        .map((message) => (
          <li key={message.id} className="space-y-1">
            {message.role === "tutor" ? (
              <Badge tone="info">{t("m35.page.ai")}</Badge>
            ) : (
              <span className="font-medium">{t("term.learner")}</span>
            )}
            <p className="whitespace-pre-wrap break-words">{message.text}</p>
            {message.role === "tutor" && message.sources.length > 0 && (
              <div>
                <h4 className="font-medium">{t("m35.sessions.sources")}</h4>
                <ol className="list-decimal ps-6">
                  {message.sources.map((source, i) => (
                    <li key={i}>
                      {citationTitle(source) ?? t("m35.sessions.sourceNumber", { number: i + 1 })}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </li>
        ))}
    </ol>
  );
}

export function TutorSessions({ spaceId }: { spaceId: string }) {
  const query = useTutorSessions(spaceId);
  const name = useLearnerName((query.data?.items ?? []).map((row) => row.learnerId));
  const t = useText();
  const runtime = useRuntime();
  const locale = isPseudoLocale(runtime.locale) ? SOURCE_LOCALE : runtime.locale;
  const time = (iso: string) => formatDateTime(iso, { locale, timeZone: runtime.timeZone });
  const [opened, setOpened] = useState<string | null>(null);
  if (!query.data || readFailed(query))
    return <LoadState {...(query.isError && { retry: query.refetch })} />;
  if (!query.data.items.length) return <EmptyState title={t("m35.sessions.empty")} />;
  return (
    <ul className="space-y-3">
      {query.data.items.map((row, i) => (
        <li key={row.id} className="min-w-0 space-y-2 rounded-md border border-border-default p-3">
          <h2 className="break-words font-semibold">{name(row.learnerId, i)}</h2>
          {row.flaggedForReview && <Badge tone="warning">{t("m35.sessions.flagged")}</Badge>}
          <p>
            <time dateTime={row.startedAt}>
              {t("m35.sessions.started", { time: time(row.startedAt) })}
            </time>
          </p>
          <p>
            {row.endedAt ? (
              <time dateTime={row.endedAt}>
                {t("m35.sessions.ended", { time: time(row.endedAt) })}
              </time>
            ) : (
              t("m35.sessions.open")
            )}
          </p>
          <p>{t("m35.sessions.count", { count: formatNumber(row.messageCount, locale) })}</p>
          <Button
            aria-expanded={opened === row.id}
            onClick={() => setOpened(opened === row.id ? null : row.id)}
          >
            {t(opened === row.id ? "m35.sessions.hide" : "m35.sessions.show")}
          </Button>
          {opened === row.id && <Transcript key={row.id} id={row.id} />}
        </li>
      ))}
    </ul>
  );
}
