import { useText } from "@nexus/i18n";
import { useLiveJoins, useLiveRecordings, useLiveSession } from "@nexus/services";
import { EmptyState } from "@nexus/ui-core";
import { LoadState, readFailed } from "../m35/MasteryList";
import { useSessionTime, type Space } from "./LiveSessionList";
import { LiveSummaryPanel } from "./LiveSummaryPanel";

export function LiveSessionView({
  sessionId,
  spaces,
  staffIds,
  activeStaffIds,
  ownIds,
  admin,
  host,
}: {
  sessionId: string;
  spaces: readonly Space[];
  staffIds: readonly string[];
  activeStaffIds: readonly string[];
  ownIds: readonly string[];
  admin: boolean;
  host: boolean;
}) {
  const t = useText();
  const time = useSessionTime();
  const session = useLiveSession(sessionId);
  const joins = useLiveJoins(sessionId);
  const recordings = useLiveRecordings(sessionId);
  if (!session.data || readFailed(session))
    return <LoadState {...(session.isError && { retry: session.refetch })} />;
  const row = session.data;
  const space = spaces.find((s) => s.id === row.courseSpaceId);
  const teaches = (id: string) =>
    admin || row.hostStaffProfileIds.includes(id) || space?.staffProfileIds.includes(id);
  const staff = admin || staffIds.some(teaches);
  const visibleJoins = (joins.data?.items ?? []).filter(
    (j) => staff || ownIds.includes(j.profileId),
  );
  const visibleRecordings = (recordings.data?.items ?? []).filter(
    (r) => staff || (r.status === "ready" && r.visibleToLearners),
  );
  return (
    <article className="min-w-0 space-y-4 break-words">
      <header className="space-y-1">
        <h2 className="text-page-title font-semibold">{row.title}</h2>
        <p>
          {space?.title ??
            (row.courseSpaceId === null ? t("m36.page.institution") : t("m36.page.space"))}
        </p>
        <p>
          {t("m36.list.range", { start: time(row.scheduledStart), end: time(row.scheduledEnd) })}
        </p>
        <p>{t(`m36.status.${row.status}`)}</p>
        {row.recordingEnabled && <p>{t("m36.list.recorded")}</p>}
      </header>
      <section className="space-y-2">
        <h3 className="font-semibold">{t("m36.joins.heading")}</h3>
        {!joins.data || readFailed(joins) ? (
          <LoadState {...(joins.isError && { retry: joins.refetch })} />
        ) : staff ? (
          <p>
            {t("m36.joins.total", {
              people: new Set(visibleJoins.map((j) => j.profileId)).size,
              minutes: Math.round(visibleJoins.reduce((sum, j) => sum + j.durationSeconds, 0) / 60),
            })}
          </p>
        ) : !visibleJoins.length ? (
          <EmptyState title={t("m36.joins.empty")} />
        ) : (
          <ul>
            {visibleJoins.map((j) => (
              <li key={j.id}>
                {t("m36.joins.own", {
                  time: time(j.joinedAt),
                  minutes: Math.round(j.durationSeconds / 60),
                })}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-2">
        <h3 className="font-semibold">{t("m36.recordings.heading")}</h3>
        {!recordings.data || readFailed(recordings) ? (
          <LoadState {...(recordings.isError && { retry: recordings.refetch })} />
        ) : !visibleRecordings.length ? (
          <EmptyState title={t("m36.recordings.empty")} />
        ) : (
          <ul className="space-y-2">
            {visibleRecordings.map((r) => (
              <li key={r.id} className="rounded-md border border-border-default p-3">
                <p className="font-medium">{t(`m36.recordingStatus.${r.status}`)}</p>
                {r.durationSeconds !== null && (
                  <p>{t("m36.recordings.duration", { seconds: r.durationSeconds })}</p>
                )}
                {r.sizeBytes !== null && <p>{t("m36.recordings.size", { bytes: r.sizeBytes })}</p>}
                <time dateTime={r.deleteOn}>
                  {t("m36.recordings.deleted", {
                    date: new Date(r.deleteOn + "T12:00:00").valueOf(),
                  })}
                </time>
                <p>{t("m36.recordings.notice")}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <LiveSummaryPanel
        sessionId={sessionId}
        staff={staff}
        canPublish={host && activeStaffIds.some(teaches)}
      />
    </article>
  );
}
