import type { ClassGroup, Subject, SubjectOffering } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useCalendars, useClassGroups, useSubjectOfferings, useTenant } from "@nexus/services";
import { Badge, Button, Card, EmptyState, Select, Skeleton } from "@nexus/ui-core";
import { BookOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { currentYear } from "../m01/calendarYears";
import { todayIn } from "../m02/accessShared";
import { AddOfferingsDialog } from "./AddOfferingsDialog";
import { OfferingDialog, RemoveOfferingDialog } from "./OfferingDialog";
import { institutionOptions } from "./structureForm";
import { isWhole, useTeacherNames } from "./teachers";

export interface OfferingsCardProps {
  readonly subjects: readonly Subject[];
  readonly canManage: boolean;
  readonly online: boolean;
}

/** Which class learns which subject, with whom: filtered by academic year and class (M15, L1). */
export function OfferingsCard({ subjects, canManage, online }: OfferingsCardProps) {
  const t = useText();
  const { timeZone } = useRuntime();
  const tenant = useTenant();
  const institutions = tenant.data?.institutions ?? [];
  const [chosenInstitution, setChosenInstitution] = useState("");
  const institutionId = chosenInstitution || (institutions[0]?.id ?? null);
  const calendars = useCalendars(institutionId);
  const classGroups = useClassGroups();
  const [chosenYear, setChosenYear] = useState<string | null>(null);
  const years = calendars.data?.items ?? [];
  const yearId = chosenYear ?? currentYear(years, todayIn(timeZone))?.id ?? "";
  const [groupId, setGroupId] = useState("");
  const offerings = useSubjectOfferings(yearId || null, groupId || null);
  const teacherName = useTeacherNames(canManage);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<{ row: SubjectOffering; remove: boolean } | null>(null);

  const yearOf = (id: string) => years.find((year) => year.id === id);
  const all = classGroups.data?.items ?? [];
  const groupOf = (id: string) => all.find((row) => row.id === id);
  const label = (row: ClassGroup) => `${row.name} (${row.code})`;
  const groups = all
    .filter(
      (row) =>
        row.institutionId === institutionId && (yearId === "" || row.academicYearId === yearId),
    )
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const several = institutions.length > 1;
  const list = (offerings.data?.items ?? []).filter(
    (row) => !several || groupOf(row.classGroupId)?.institutionId === institutionId,
  );
  const subjectOf = (id: string) => subjects.find((row) => row.id === id);
  const nameOf = (row: SubjectOffering) =>
    `${subjectOf(row.subjectId)?.name ?? row.subjectId}, ${groupOf(row.classGroupId)?.name ?? ""}`;
  const openGroup = open && groupOf(open.row.classGroupId);

  return (
    <Card
      title={t("m15.subjects.offeringsTitle")}
      actions={
        canManage ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={!online || groups.length === 0}
            onClick={() => setAdding(true)}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("m15.offering.add")}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-4">
          {several && (
            <Select
              label={t("m15.write.institution")}
              options={institutionOptions(institutions)}
              value={institutionId ?? ""}
              onChange={(e) => {
                setChosenInstitution(e.target.value);
                setChosenYear(null);
                setGroupId("");
              }}
              containerClassName="w-full sm:w-56"
            />
          )}
          <Select
            label={t("m15.subjects.academicYear")}
            options={[
              { value: "", label: t("m15.subjects.allYears") },
              ...years.map((year) => ({ value: year.id, label: year.academicYear })),
            ]}
            value={yearId}
            onChange={(e) => {
              setChosenYear(e.target.value);
              setGroupId("");
            }}
            containerClassName="w-full sm:w-56"
          />
          <Select
            label={t("m15.offering.group")}
            options={[
              { value: "", label: t("m15.offering.allGroups") },
              ...groups.map((row) => ({ value: row.id, label: label(row) })),
            ]}
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            containerClassName="w-full sm:w-56"
          />
        </div>

        {offerings.isPending && !offerings.data ? (
          <Skeleton className="h-24 w-full" />
        ) : offerings.isError && !offerings.data ? (
          <EmptyState
            tone="error"
            title={t("m15.subjects.offeringsError")}
            action={
              <Button variant="secondary" onClick={() => void offerings.refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : list.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title={t(groupId ? "m15.offering.noneInGroup" : "m15.subjects.offeringsEmpty")}
          />
        ) : (
          <>
            {!isWhole(offerings.data) && (
              <p className="text-body-sm text-text-secondary">{t("m15.offering.more")}</p>
            )}
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {list.map((row) => {
                const subject = subjectOf(row.subjectId);
                const group = groupOf(row.classGroupId);
                const year = yearOf(row.academicYearId);
                const period = year?.periods.find((item) => item.id === row.periodId);
                return (
                  <li
                    key={row.id}
                    className="min-w-0 space-y-1.5 rounded-md border border-border-default bg-bg-raised p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-words text-body font-medium text-text-primary">
                        {subject?.name ?? row.subjectId}
                      </span>
                      {subject && <Badge tone="neutral">{subject.code}</Badge>}
                    </div>
                    <p className="break-words text-body-sm text-text-secondary">
                      {group ? label(group) : row.classGroupId}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-body-sm text-text-muted">
                      {year && <Badge tone="brand">{year.academicYear}</Badge>}
                      {period && <Badge tone="neutral">{period.name}</Badge>}
                      {row.weeklyPeriods !== null && (
                        <span>{t("m15.subjects.weeklyPeriods", { count: row.weeklyPeriods })}</span>
                      )}
                    </div>
                    {canManage &&
                      (row.staffProfileIds.length === 0 ? (
                        <Badge tone="warning">{t("m15.offering.noTeacher")}</Badge>
                      ) : (
                        <p className="break-words text-body-sm text-text-secondary">
                          {row.staffProfileIds.map(teacherName).join(", ")}
                        </p>
                      ))}
                    {canManage && group && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!online}
                          aria-label={t("m15.write.editNamed", { name: nameOf(row) })}
                          onClick={() => setOpen({ row, remove: false })}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                          {t("common.edit")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!online}
                          aria-label={t("m15.offering.removeNamed", { name: nameOf(row) })}
                          onClick={() => setOpen({ row, remove: true })}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                          {t("m15.offering.remove")}
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      {adding && (
        <AddOfferingsDialog
          groups={groups.map((group) => {
            const year = yearOf(group.academicYearId)?.academicYear;
            return { group, label: year ? `${label(group)} · ${year}` : label(group) };
          })}
          firstGroupId={groupId || (groups[0]?.id ?? "")}
          subjects={subjects}
          online={online}
          onClose={() => setAdding(false)}
        />
      )}
      {open && openGroup && !open.remove && (
        <OfferingDialog
          offering={open.row}
          group={openGroup}
          calendar={yearOf(open.row.academicYearId)}
          name={nameOf(open.row)}
          online={online}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.remove && (
        <RemoveOfferingDialog
          offering={open.row}
          name={nameOf(open.row)}
          online={online}
          onClose={() => setOpen(null)}
        />
      )}
    </Card>
  );
}
