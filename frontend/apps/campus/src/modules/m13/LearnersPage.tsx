import type { Learner, Person } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { ApiRequestError, useLearnerPage, useMe, usePeopleByIds } from "@nexus/services";
import { Badge, Button, DataTablePagination, EmptyState, Skeleton } from "@nexus/ui-core";
import { GraduationCap, Plus, SearchX } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ModuleFigures } from "../../app/ModuleFigures";
import { LastSynced } from "../../app/LastSynced";
import { useOnline } from "../../app/RouteGuard";
import { useSettled } from "../../app/useSettled";
import { Forbidden } from "../../pages/Forbidden";
import { LearnerDialog } from "./LearnerDialog";
import { FIRST_VIEW, LearnerFilters, type LearnerView } from "./LearnerFilters";
import { LEARNER_STATUS, LearnerProfile } from "./LearnerProfile";

function isForbidden(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 403;
}

function personDisplayName(person: Person): string {
  return person.preferredName ? `${person.preferredName} (${person.legalName})` : person.legalName;
}

function LearnerRow({
  learner,
  person,
  naming,
}: {
  learner: Learner;
  person: Person | undefined;
  /** The name is still on its way. */
  naming: boolean;
}) {
  const t = useText();
  const [statusKey, statusTone] = LEARNER_STATUS[learner.status];
  return (
    <li className="min-w-0">
      <Link
        to={`/learners?learner=${encodeURIComponent(learner.id)}`}
        className="flex min-h-11 items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary"
      >
        <div className="min-w-0 sm:grid sm:flex-1 sm:grid-cols-[2fr_1fr] sm:items-center sm:gap-4">
          {person ? (
            <p className="break-words text-body font-semibold text-text-primary">
              {personDisplayName(person)}
            </p>
          ) : (
            naming && <Skeleton className="h-5 w-40" />
          )}
          <p
            className={
              person || naming
                ? "font-mono text-number-sm text-text-secondary"
                : "font-mono text-body font-semibold text-text-primary"
            }
          >
            {learner.learnerNumber}
          </p>
        </div>
        <div className="shrink-0">
          <Badge tone={statusTone}>{t(statusKey)}</Badge>
        </div>
      </Link>
    </li>
  );
}

/**
 * Learner records (M13, L1): the server searches, filters and orders; the screen holds one page (NEX-891). A learner
 * opens in `LearnerProfile` via the `?learner=` search param (the campus router mounts one exact route per module).
 */
export function LearnersPage() {
  const t = useText();
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useState<LearnerView>(FIRST_VIEW);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const search = useSettled(view.search.trim());
  const learners = useLearnerPage({
    sort: view.sort,
    ...(view.status ? { status: view.status } : {}),
    ...(view.classGroupId ? { classGroupId: view.classGroupId } : {}),
    ...(search ? { search } : {}),
    page,
    pageSize,
  });
  const rows = learners.data?.items ?? [];
  const people = usePeopleByIds(rows.map((row) => row.personId));
  const me = useMe();
  const online = useOnline();
  const canManage = me.data?.permissions.includes("m13.learner.manage") ?? false;
  const [adding, setAdding] = useState(false);

  const selectedLearnerId = searchParams.get("learner")?.trim() || null;
  if (selectedLearnerId !== null) {
    return <LearnerProfile learnerId={selectedLearnerId} onBack={() => setSearchParams({})} />;
  }

  const narrowed = search !== "" || view.status !== "" || view.classGroupId !== "";
  if (isForbidden(learners.error) && !learners.data) return <Forbidden />;
  const failed = learners.isError && (!learners.data || learners.isPlaceholderData);
  const loading = (learners.isPending && !failed) || (people.isLoading && people.byId.size === 0);
  const total = learners.data?.total ?? 0;
  const change = (next: Partial<LearnerView>) => {
    setView((now) => ({ ...now, ...next }));
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-sans text-page-title font-semibold text-text-primary">
            {t("m13.nav.title")}
          </h1>
          <p className="text-body text-text-secondary">{t("m13.learners.intro")}</p>
          <LastSynced updatedAt={learners.dataUpdatedAt} />
        </div>
        {canManage && (
          <Button disabled={!online} onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("m13.write.add")}
          </Button>
        )}
      </header>
      <ModuleFigures moduleId="M13" />

      {!narrowed && !loading && !failed && total === 0 ? (
        <EmptyState
          icon={<GraduationCap className="h-6 w-6" />}
          title={t("m13.learners.empty")}
          description={t("m13.learners.emptyBody")}
        />
      ) : (
        <div className="space-y-4">
          <LearnerFilters view={view} onChange={change} />
          {failed ? (
            <EmptyState
              tone="error"
              title={t(online ? "m13.learners.error" : "m13.learners.needsInternet")}
              action={
                <Button variant="secondary" onClick={() => void learners.refetch()}>
                  {t("common.retry")}
                </Button>
              }
            />
          ) : loading ? (
            <div className="space-y-2" role="status" aria-label={t("common.loading")}>
              {Array.from({ length: 6 }, (_, n) => (
                <Skeleton key={n} className="h-11 w-full" />
              ))}
            </div>
          ) : total === 0 ? (
            <EmptyState
              icon={<SearchX className="h-6 w-6" />}
              title={t("m13.learners.noMatches")}
              description={t("m13.learners.noMatchesBody")}
            />
          ) : (
            <>
              <ul
                aria-label={t("m13.learners.listLabel")}
                aria-busy={learners.isPlaceholderData}
                className="divide-y divide-border-default overflow-hidden rounded-lg border border-border-default bg-bg-surface"
              >
                {rows.map((row) => (
                  <LearnerRow
                    key={row.id}
                    learner={row}
                    person={people.byId.get(row.personId)}
                    naming={people.isUpdating}
                  />
                ))}
              </ul>
              <DataTablePagination
                page={page}
                pageSize={pageSize}
                total={total}
                pageSizes={[25, 50, 100]}
                loading={learners.isPlaceholderData}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </>
          )}
        </div>
      )}
      {adding && (
        <LearnerDialog
          online={online}
          onClose={() => setAdding(false)}
          onSaved={(id) => setSearchParams({ learner: id })}
        />
      )}
    </div>
  );
}

export default LearnersPage;
