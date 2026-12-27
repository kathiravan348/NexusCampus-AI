import { IssuedDocumentKindSchema } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { ApiRequestError, useIssuedDocuments, useMe, useNamesOfLearners } from "@nexus/services";
import { Button, EmptyState, Select, Skeleton } from "@nexus/ui-core";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { LastSynced } from "../../app/LastSynced";
import { useOnline } from "../../app/RouteGuard";
import { Forbidden } from "../../pages/Forbidden";
import { DocumentList } from "./DocumentList";
import { DocumentView } from "./DocumentView";
import { IdCardsDialog } from "./IdCardsDialog";
import { IssueDialog } from "./IssueDialog";
import { LearnerField, useFirstLearners } from "../../app/PersonField";

export function DocumentsPage() {
  const t = useText();
  const online = useOnline();
  const me = useMe();
  const [learnerId, setLearnerId] = useState("");
  const staff = !!me.data?.permissions.includes("m23.documents.read");
  // For staff the server looks for the documents of the chosen learner, who may stand far down the list.
  const documents = useIssuedDocuments(staff ? learnerId || null : null);
  const [kind, setKind] = useState("");
  const [open, setOpen] = useState<"issue" | "cards" | null>(null);
  const family = useFirstLearners(undefined, me.data !== undefined && !staff);
  const { names } = useNamesOfLearners([
    ...(documents.data?.items ?? []).map((row) => row.learnerId),
    ...(staff ? [] : family.rows.map((row) => row.id)),
  ]);
  const [params, setParams] = useSearchParams();
  const id = params.get("document");
  if ([me.error, documents.error].some((e) => e instanceof ApiRequestError && e.status === 403)) {
    return <Forbidden />;
  }

  const may = (permission: string) => !!me.data?.permissions.includes(permission);
  const canIssue = may("m23.documents.issue");
  const canLearners = may("m13.learner.read");
  const canStaff = may("m47.staff.read");
  const items = documents.data?.items ?? [];
  const learners = new Set(family.rows.map((row) => row.id));
  for (const row of items) {
    if (row.learnerId !== null) learners.add(row.learnerId);
  }
  const selected = items.find((row) => row.id === id);
  function openDocument(value: string | null) {
    const next = new URLSearchParams(params);
    if (value === null) next.delete("document");
    else next.set("document", value);
    setParams(next);
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m23.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m23.page.intro")}</p>
        <LastSynced updatedAt={documents.dataUpdatedAt} />
        {canIssue && id === null && (
          <div className="flex flex-wrap gap-2 pt-2">
            {canLearners && (
              <Button className="min-h-11" disabled={!online} onClick={() => setOpen("issue")}>
                {t("m23.issue.title")}
              </Button>
            )}
            {(canLearners || canStaff) && (
              <Button
                className="min-h-11"
                variant="secondary"
                disabled={!online}
                onClick={() => setOpen("cards")}
              >
                {t("m23.cards.title")}
              </Button>
            )}
          </div>
        )}
      </header>
      {(me.isError && !me.data) || (documents.isError && !documents.data) ? (
        <EmptyState
          tone="error"
          title={t("m23.page.failed")}
          action={
            <Button
              className="min-h-11"
              onClick={() => {
                void me.refetch();
                void documents.refetch();
              }}
            >
              {t("common.retry")}
            </Button>
          }
        />
      ) : !online && (!me.data || !documents.data) ? (
        <EmptyState title={t("common.offline")} />
      ) : !me.data || !documents.data ? (
        <div role="status" aria-label={t("common.loading")}>
          <Skeleton className="h-24 w-full" />
        </div>
      ) : id !== null ? (
        <div className="space-y-4">
          <Button className="min-h-11" variant="secondary" onClick={() => openDocument(null)}>
            {t("m23.view.back")}
          </Button>
          {selected ? (
            <DocumentView
              key={selected.id}
              document={selected}
              showReason={staff}
              canRevoke={canIssue}
              canPrint={!staff || canLearners}
            />
          ) : (
            <EmptyState title={t("m23.view.unavailable")} />
          )}
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {staff && (
              <LearnerField
                className="min-h-11"
                label={t("m23.filter.learner")}
                noneLabel={t("m23.filter.allLearners")}
                value={learnerId}
                onChange={(id) => setLearnerId(id)}
              />
            )}
            {!staff && learners.size > 1 && (
              <Select
                className="min-h-11"
                label={t("m23.filter.learner")}
                value={learnerId}
                options={[
                  { value: "", label: t("m23.filter.allLearners") },
                  ...Array.from(learners, (value) => ({
                    value,
                    label: names.get(value) ?? t("term.learner"),
                  })),
                ]}
                onChange={(event) => setLearnerId(event.target.value)}
              />
            )}
            {staff && (
              <Select
                className="min-h-11"
                label={t("m23.filter.kind")}
                value={kind}
                options={[
                  { value: "", label: t("m23.filter.allKinds") },
                  ...IssuedDocumentKindSchema.options.map((value) => ({
                    value,
                    label: t(`m23.kind.${value}`),
                  })),
                ]}
                onChange={(event) => setKind(event.target.value)}
              />
            )}
          </div>
          {documents.isPlaceholderData ? (
            <div role="status" aria-label={t("common.loading")}>
              <Skeleton className="h-24 w-full" />
            </div>
          ) : (
            <DocumentList
              documents={items.filter(
                (row) =>
                  (!learnerId || row.learnerId === learnerId) &&
                  (!staff || !kind || row.kind === kind),
              )}
              names={names}
              onOpen={openDocument}
            />
          )}
        </>
      )}
      {open === "issue" && (
        <IssueDialog
          learnerId={learnerId}
          online={online}
          onClose={() => setOpen(null)}
          onIssued={(documentId) => {
            setOpen(null);
            openDocument(documentId);
          }}
        />
      )}
      {open === "cards" && (
        <IdCardsDialog
          canLearners={canLearners}
          canStaff={canStaff}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

export default DocumentsPage;
