import type { Assessment } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  ApiRequestError,
  useAssessments,
  useGradingSchemes,
  useMe,
  useRubrics,
  useSaveMarkEntry,
  useSubjectOfferings,
  useSubjectOfferingsByIds,
  useSubjects,
} from "@nexus/services";
import { Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { ClassField, useClassChoices } from "../../app/ClassField";
import { ModuleFigures } from "../../app/ModuleFigures";
import { LastSynced } from "../../app/LastSynced";
import { useOnline } from "../../app/RouteGuard";
import { Forbidden } from "../../pages/Forbidden";
import { AssessmentDialog } from "./AssessmentDialog";
import { AssessmentList } from "./AssessmentList";
import { AssessmentSteps } from "./AssessmentSteps";
import { GradebookPapers } from "./GradebookPapers";
import { MarkSheet } from "./MarkSheet";
import { SchemesCard } from "./SchemesCard";
import { WeightsDialog } from "./WeightsDialog";

export function GradebookPage() {
  const t = useText();
  const [params, setParams] = useSearchParams();
  const me = useMe();
  const rubrics = useRubrics();
  const subjects = useSubjects();
  const schemes = useGradingSchemes();
  const online = useOnline();
  const [editing, setEditing] = useState<Assessment | "new" | null>(null);
  const [weighing, setWeighing] = useState(false);
  const groupParam = params.get("group");
  const assessments = useAssessments(
    groupParam,
    groupParam !== null || params.get("assessment") !== null,
  );
  const selected = assessments.data?.items.find((row) => row.id === params.get("assessment"));
  // A link may name only the assessment; then its class is looked up through its subject.
  const linked = useSubjectOfferingsByIds(
    [selected?.subjectOfferingId],
    groupParam === null && selected !== undefined,
  ).data?.[0];
  const groupId = groupParam ?? linked?.classGroupId ?? "";
  const offerings = useSubjectOfferings(null, groupId, groupId !== "");
  const choices = useClassChoices(groupId);
  const writer = useSaveMarkEntry(selected?.id ?? null);

  if (
    [assessments.error, choices.error, me.error, rubrics.error].some(
      (error) => error instanceof ApiRequestError && error.status === 403,
    )
  ) {
    return <Forbidden />;
  }

  const failed =
    (assessments.isError && !assessments.data) ||
    choices.failed ||
    (me.isError && !me.data) ||
    (selected?.rubricId != null && rubrics.isError && !rubrics.data);

  const groupOfferingIds = new Set<string>();
  for (const row of offerings.data?.items ?? []) {
    if (row.classGroupId === groupId) groupOfferingIds.add(row.id);
  }
  const visibleAssessments = !assessments.data
    ? []
    : groupParam !== null
      ? assessments.data.items
      : assessments.data.items.filter((row) => groupOfferingIds.has(row.subjectOfferingId));
  const selectedRubric = selected?.rubricId
    ? (rubrics.data?.items.find((row) => row.id === selected.rubricId) ?? null)
    : null;
  const permissions = me.data?.permissions ?? [];
  const canEnter = permissions.includes("m20.marks.enter");
  const isHead = permissions.includes("m15.structure.manage");
  const institutionId = choices.rows.find((row) => row.id === groupId)?.institutionId;
  const taught = (offerings.data?.items ?? [])
    .filter((row) => row.classGroupId === groupId)
    .map((row) => ({
      id: row.id,
      name: subjects.data?.items.find((item) => item.id === row.subjectId)?.name ?? row.id,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const ownSchemes = (schemes.data?.items ?? []).filter(
    (row) => row.institutionId === institutionId,
  );
  const needsRubric = selected?.rubricId != null && !rubrics.data;

  return (
    <div className="min-w-0 space-y-6">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m20.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m20.page.intro")}</p>
        <LastSynced updatedAt={assessments.dataUpdatedAt} />
      </header>
      <ModuleFigures moduleId="M20" />
      {failed ? (
        <EmptyState tone="error" title={t("common.error")} />
      ) : choices.loading ||
        (assessments.isLoading && !assessments.data) ||
        !me.data ||
        needsRubric ? (
        <p role="status">{t("common.loading")}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <ClassField
              choices={choices}
              className="min-h-11"
              containerClassName="w-full sm:flex-1"
              label={t("m20.page.classGroup")}
              placeholder={t("common.selectOption")}
              value={groupId}
              onChange={(id) => setParams(id ? { group: id } : {})}
            />
          </div>
          {groupId && canEnter && taught.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <Button disabled={!online} onClick={() => setEditing("new")}>
                {t("m20.setup.add")}
              </Button>
              <Button variant="secondary" disabled={!online} onClick={() => setWeighing(true)}>
                {t("m20.weights.title")}
              </Button>
            </div>
          )}
          {groupId && (
            <AssessmentList
              assessments={visibleAssessments}
              selectedId={selected?.id ?? null}
              onSelect={(id) => setParams({ group: groupId, assessment: id })}
            />
          )}
          {selected && canEnter && (
            <AssessmentSteps
              key={`${selected.id}.${selected.status}`}
              assessment={selected}
              isHead={isHead}
              online={online}
              onEdit={() => setEditing(selected)}
            />
          )}
          {selected && (
            <MarkSheet
              key={selected.id}
              assessment={selected}
              rubric={selectedRubric}
              canEnter={canEnter}
              writer={writer}
            />
          )}
          {groupId && permissions.includes("m13.learner.read") && (
            <GradebookPapers
              key={groupId}
              group={groupId}
              subjects={taught}
              assessments={visibleAssessments}
              schemes={ownSchemes}
            />
          )}
          {isHead && <SchemesCard online={online} />}
          {editing !== null && (
            <AssessmentDialog
              assessment={editing === "new" ? null : editing}
              subjects={taught}
              rubrics={rubrics.data?.items ?? []}
              online={online}
              onClose={() => setEditing(null)}
              onSaved={(row) => {
                setEditing(null);
                setParams({ group: groupId, assessment: row.id });
              }}
            />
          )}
          {weighing && (
            <WeightsDialog
              subjects={taught}
              startWith={selected?.subjectOfferingId}
              assessments={visibleAssessments}
              schemes={ownSchemes}
              online={online}
              onClose={() => setWeighing(false)}
            />
          )}
        </>
      )}
    </div>
  );
}

export default GradebookPage;
