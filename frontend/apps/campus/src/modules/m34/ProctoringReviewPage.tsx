import { useText } from "@nexus/i18n";
import {
  useLearners,
  useMe,
  useOnlineTests,
  usePeople,
  useProctoringSessions,
} from "@nexus/services";
import { Button, EmptyState } from "@nexus/ui-core";
import { ArrowLeft } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Link, useSearchParams } from "react-router";
import { LastSynced } from "../../app/LastSynced";
import { FlagReview } from "./FlagReview";
import { IdentityDecision } from "./IdentityDecision";
import { SessionList } from "./SessionList";

function subscribeOnline(refresh: () => void) {
  window.addEventListener("online", refresh);
  window.addEventListener("offline", refresh);
  return () => {
    window.removeEventListener("online", refresh);
    window.removeEventListener("offline", refresh);
  };
}

export function ProctoringReviewPage() {
  const t = useText();
  const sessions = useProctoringSessions();
  const tests = useOnlineTests();
  const learners = useLearners();
  const people = usePeople();
  const me = useMe();
  const [params] = useSearchParams();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const selectedId = params.get("session");
  const rows = sessions.data?.items ?? [];
  const selected = rows.find((row) => row.id === selectedId);
  const titles = new Map(tests.data?.items.map((test) => [test.id, test.title]));
  const names = new Map(people.data?.items.map((person) => [person.id, person.legalName]));
  const learnerNames = new Map(
    learners.data?.items.map((learner) => [learner.id, names.get(learner.personId) ?? learner.id]),
  );
  const staffName = (id: string) => {
    const profile = me.data?.roleProfiles.find((row) => row.id === id);
    return (profile && names.get(profile.personId)) ?? id;
  };

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m34.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m34.page.intro")}</p>
        <LastSynced updatedAt={sessions.dataUpdatedAt} />
      </header>
      {selectedId !== null && (
        <Link
          to={{ search: "" }}
          className="inline-flex items-center gap-2 rounded-xs text-brand-primary-text underline focus-visible:ring-2 focus-visible:ring-brand-primary"
        >
          <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
          {t("m34.session.back")}
        </Link>
      )}
      {sessions.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : sessions.isError && !sessions.data ? (
        <EmptyState
          tone="error"
          title={t("m34.list.error")}
          action={<Button onClick={() => void sessions.refetch()}>{t("common.retry")}</Button>}
        />
      ) : selectedId !== null ? (
        selected ? (
          <section key={selected.id} className="min-w-0 space-y-4">
            <h2 className="break-words text-section-title font-semibold">
              {t("m34.session.detailHeading", {
                learner: learnerNames.get(selected.learnerId) ?? selected.learnerId,
                test: titles.get(selected.testId) ?? selected.testId,
              })}
            </h2>
            {!online && <p role="status">{t("m34.offline.connectToReview")}</p>}
            <FlagReview sessionId={selected.id} online={online} staffName={staffName} />
            <IdentityDecision
              session={selected}
              canManage={me.data?.permissions.includes("m34.proctoring.manage") ?? false}
              online={online}
              staffName={staffName}
              refresh={() => void sessions.refetch()}
            />
          </section>
        ) : (
          <EmptyState
            title={t("m34.session.notFound")}
            description={t("m34.session.notFoundBody")}
          />
        )
      ) : rows.length === 0 ? (
        <EmptyState title={t("m34.list.empty")} description={t("m34.list.emptyBody")} />
      ) : (
        [...new Set(rows.map((row) => row.testId))].map((testId) => (
          <section key={testId} className="space-y-2">
            <h2 className="break-words text-section-title font-semibold">
              {titles.get(testId) ?? testId}
            </h2>
            <ul className="grid gap-3 md:grid-cols-2">
              {rows
                .filter((row) => row.testId === testId)
                .map((session) => (
                  <SessionList
                    key={session.id}
                    session={session}
                    learner={learnerNames.get(session.learnerId) ?? session.learnerId}
                  />
                ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

export default ProctoringReviewPage;
