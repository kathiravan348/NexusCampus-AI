import type { ClassGroup, ClassGroupKind, Program } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import {
  useCalendars,
  useClassGroups,
  usePrograms,
  useSubjects,
  useTenant,
  useYearLevels,
} from "@nexus/services";
import { Badge, Button, Card, EmptyState, Select, Skeleton } from "@nexus/ui-core";
import { Layers, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { currentYear } from "../m01/calendarYears";
import { todayIn } from "../m02/accessShared";
import { AddClassGroupDialog } from "./AddClassGroupDialog";
import { CopyYearDialog } from "./CopyYearDialog";
import { PROGRAM_KIND_KEY } from "./kinds";
import { ProgramDialog } from "./ProgramDialog";
import { TemplateDialog, withTemplate } from "./TemplateDialog";

const CLASS_GROUP_KIND_KEY: Readonly<Record<ClassGroupKind, MessageKey>> = {
  section: "m15.classGroupKind.section",
  batch: "m15.classGroupKind.batch",
  cohort: "m15.classGroupKind.cohort",
  group: "m15.classGroupKind.group",
};

export interface ProgramsTabProps {
  readonly canManage: boolean;
  readonly online: boolean;
}

/** Programs with ordered year levels and class groups; unassigned batches sit under No year level. */
export function ProgramsTab({ canManage, online }: ProgramsTabProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const programs = usePrograms();
  const yearLevels = useYearLevels();
  const classGroups = useClassGroups();
  const tenant = useTenant();
  const subjects = useSubjects();
  const [addOpen, setAddOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<ClassGroup | null>(null);
  const [chosenYear, setChosenYear] = useState<string | null>(null);
  const onlyInstitution =
    tenant.data?.institutions.length === 1 ? tenant.data.institutions[0]!.id : null;
  const calendars = useCalendars(onlyInstitution);
  const years = calendars.data?.items ?? [];
  // Opens on the running year; after a few years the classes of all of them are too many to read.
  const yearId = chosenYear ?? currentYear(years, todayIn(timeZone))?.id ?? "";
  const [templateOpen, setTemplateOpen] = useState(false);
  /** The program in the dialog; `"new"` adds one. */
  const [editing, setEditing] = useState<Program | "new" | null>(null);

  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const loading =
    (programs.isPending && !programs.data) ||
    (yearLevels.isPending && !yearLevels.data) ||
    (classGroups.isPending && !classGroups.data);
  const failed =
    (programs.isError && !programs.data) ||
    (yearLevels.isError && !yearLevels.data) ||
    (classGroups.isError && !classGroups.data);

  if (loading) {
    return (
      <div className="space-y-4" role="status" aria-label={t("common.loading")}>
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (failed) {
    return (
      <EmptyState
        tone="error"
        title={t("m15.structure.error")}
        action={
          <Button
            variant="secondary"
            onClick={() => {
              void programs.refetch();
              void yearLevels.refetch();
              void classGroups.refetch();
            }}
          >
            {t("common.retry")}
          </Button>
        }
      />
    );
  }

  const programList = programs.data?.items ?? [];
  const yearLevelList = yearLevels.data?.items ?? [];
  const allGroups = classGroups.data?.items ?? [];
  const classGroupList = allGroups.filter((row) => yearId === "" || row.academicYearId === yearId);
  const yearName = (id: string) => years.find((year) => year.id === id)?.academicYear;
  const institutions = tenant.data?.institutions ?? [];
  const levelsOf = (programId: string) =>
    yearLevelList
      .filter((yl) => yl.programId === programId)
      .sort((a, b) => a.order - b.order || a.code.localeCompare(b.code));
  // Without the subjects the template dialog could not tell what is already there.
  const canUseTemplate = withTemplate(institutions).length > 0 && subjects.data !== undefined;

  const renderGroupCards = (groups: readonly ClassGroup[]) => (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {groups.map((group) => {
        const capacityText =
          group.capacity !== null
            ? t("m15.programs.capacity", { capacity: formatNumber(group.capacity, safeLocale) })
            : t("m15.programs.capacityOpen");
        return (
          <li
            key={group.id}
            className="min-w-0 space-y-1.5 rounded-md border border-border-default bg-bg-raised p-3"
          >
            <p className="break-words text-body font-medium text-text-primary">{group.name}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{group.code}</Badge>
              <Badge tone="info">{t(CLASS_GROUP_KIND_KEY[group.kind])}</Badge>
              {years.length > 1 && yearName(group.academicYearId) && (
                <Badge tone="brand">{yearName(group.academicYearId)}</Badge>
              )}
            </div>
            <p className="font-mono text-number-sm text-text-secondary tabular-nums">
              {capacityText}
            </p>
            {canManage && (
              <Button
                size="sm"
                variant="ghost"
                disabled={!online}
                aria-label={t("m15.write.editNamed", { name: group.name })}
                onClick={() => setEditingGroup(group)}
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                {t("common.edit")}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {!online && (
            <p id="m15-add-offline-hint" className="text-body-sm text-text-secondary">
              {t("common.offline")}
            </p>
          )}
          {canUseTemplate && (
            <Button variant="secondary" disabled={!online} onClick={() => setTemplateOpen(true)}>
              {t("m15.template.open")}
            </Button>
          )}
          <Button
            variant="secondary"
            disabled={!online || institutions.length === 0}
            onClick={() => setEditing("new")}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("m15.write.addProgram")}
          </Button>
          {allGroups.length > 0 && (
            <Button variant="secondary" disabled={!online} onClick={() => setCopyOpen(true)}>
              {t("m15.copy.open")}
            </Button>
          )}
          <Button
            onClick={() => setAddOpen(true)}
            disabled={!online || programList.length === 0}
            title={!online ? t("common.offline") : undefined}
            aria-describedby={!online ? "m15-add-offline-hint" : undefined}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("m15.programs.addClassGroup")}
          </Button>
        </div>
      )}

      {years.length > 1 && (
        <Select
          label={t("m15.subjects.academicYear")}
          options={[
            { value: "", label: t("m15.subjects.allYears") },
            ...years.map((year) => ({ value: year.id, label: year.academicYear })),
          ]}
          value={yearId}
          onChange={(e) => setChosenYear(e.target.value)}
          containerClassName="w-full sm:w-56"
        />
      )}

      {programList.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-6 w-6" />}
          title={t("m15.programs.empty")}
          description={t("m15.programs.emptyBody")}
        />
      ) : (
        <div className="space-y-4">
          {programList.map((program) => {
            const levels = levelsOf(program.id);
            const groups = classGroupList.filter((cg) => cg.programId === program.id);
            const levelIds = new Set(levels.map((yl) => yl.id));
            const unassigned = groups.filter(
              (cg) => cg.yearLevelId === null || !levelIds.has(cg.yearLevelId),
            );

            return (
              <Card
                key={program.id}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="break-words">{program.name}</span>
                    <Badge tone="brand">{t(PROGRAM_KIND_KEY[program.kind])}</Badge>
                    <Badge tone="neutral">{program.code}</Badge>
                    {!program.active && <Badge tone="warning">{t("common.inactive")}</Badge>}
                  </span>
                }
                actions={
                  canManage ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!online}
                      aria-label={t("m15.write.editNamed", { name: program.name })}
                      onClick={() => setEditing(program)}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      {t("common.edit")}
                    </Button>
                  ) : undefined
                }
              >
                {levels.length === 0 && unassigned.length === 0 ? (
                  <p className="text-body-sm text-text-muted">{t("m15.programs.noYearLevels")}</p>
                ) : (
                  <div className="space-y-5">
                    {levels.map((level) => {
                      const levelGroups = groups.filter((cg) => cg.yearLevelId === level.id);
                      return (
                        <section key={level.id} className="space-y-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-sans text-body font-semibold text-text-primary">
                              {level.name}
                            </h3>
                            <Badge tone="neutral">{level.code}</Badge>
                          </div>
                          {levelGroups.length === 0 ? (
                            <p className="text-body-sm text-text-muted">
                              {t("m15.programs.noClassGroups")}
                            </p>
                          ) : (
                            renderGroupCards(levelGroups)
                          )}
                        </section>
                      );
                    })}

                    {unassigned.length > 0 && (
                      <section className="space-y-2.5">
                        <h3 className="font-sans text-body font-semibold text-text-primary">
                          {t("m15.programs.noYearLevel")}
                        </h3>
                        {renderGroupCards(unassigned)}
                      </section>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {canManage && (
        <AddClassGroupDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          online={online}
          programs={programList.filter((program) => program.active)}
          yearLevels={yearLevelList}
        />
      )}
      {editingGroup !== null && (
        <AddClassGroupDialog
          open
          group={editingGroup}
          onOpenChange={(open) => !open && setEditingGroup(null)}
          online={online}
          programs={programList}
          yearLevels={yearLevelList}
        />
      )}
      {copyOpen && (
        <CopyYearDialog
          institutions={institutions}
          classGroups={allGroups}
          online={online}
          onClose={() => setCopyOpen(false)}
          onCopied={setChosenYear}
        />
      )}
      {editing !== null && (
        <ProgramDialog
          program={editing === "new" ? null : editing}
          levels={editing === "new" ? [] : levelsOf(editing.id)}
          institutions={institutions}
          online={online}
          onClose={() => setEditing(null)}
        />
      )}
      {templateOpen && (
        <TemplateDialog
          institutions={institutions}
          programs={programList}
          subjects={subjects.data?.items ?? []}
          online={online}
          onClose={() => setTemplateOpen(false)}
        />
      )}
    </div>
  );
}
