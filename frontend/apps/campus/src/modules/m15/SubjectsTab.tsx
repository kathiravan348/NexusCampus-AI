import type { Subject } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useSubjects, useTenant } from "@nexus/services";
import { Badge, Button, Card, EmptyState, Skeleton } from "@nexus/ui-core";
import { BookOpen, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { SUBJECT_KIND_KEY } from "./kinds";
import { OfferingsCard } from "./OfferingsCard";
import { SubjectDialog } from "./SubjectDialog";

/** Subjects catalogue and academic-year filtered subject offerings (M15, L1). */
export function SubjectsTab({
  canManage,
  online,
}: {
  readonly canManage: boolean;
  readonly online: boolean;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const tenant = useTenant();
  const subjects = useSubjects();
  /** The subject in the dialog; `"new"` adds one. */
  const [editing, setEditing] = useState<Subject | "new" | null>(null);

  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const subjectList = subjects.data?.items ?? [];

  if (subjects.isPending && !subjects.data) {
    return (
      <div className="space-y-4" role="status" aria-label={t("common.loading")}>
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (subjects.isError && !subjects.data) {
    return (
      <EmptyState
        tone="error"
        title={t("m15.structure.error")}
        action={
          <Button variant="secondary" onClick={() => void subjects.refetch()}>
            {t("common.retry")}
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <Card
        title={t("m15.subjects.listTitle")}
        actions={
          canManage ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={!online || tenant.data === undefined}
              onClick={() => setEditing("new")}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("m15.write.addSubject")}
            </Button>
          ) : undefined
        }
      >
        {subjectList.length === 0 ? (
          <EmptyState icon={<BookOpen className="h-6 w-6" />} title={t("m15.subjects.empty")} />
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {subjectList.map((subject) => (
              <li
                key={subject.id}
                className="min-w-0 space-y-1.5 rounded-md border border-border-default bg-bg-raised p-3"
              >
                <p className="break-words text-body font-medium text-text-primary">
                  {subject.name}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="neutral">{subject.code}</Badge>
                  <Badge tone="info">{t(SUBJECT_KIND_KEY[subject.kind])}</Badge>
                  {!subject.active && <Badge tone="warning">{t("common.inactive")}</Badge>}
                </div>
                {subject.credits !== null && (
                  <p className="font-mono text-number-sm text-text-secondary tabular-nums">
                    {t("m15.subjects.credits", {
                      credits: formatNumber(subject.credits, safeLocale),
                    })}
                  </p>
                )}
                {canManage && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!online}
                    aria-label={t("m15.write.editNamed", { name: subject.name })}
                    onClick={() => setEditing(subject)}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    {t("common.edit")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <OfferingsCard subjects={subjectList} canManage={canManage} online={online} />
      {editing !== null && (
        <SubjectDialog
          subject={editing === "new" ? null : editing}
          institutions={tenant.data?.institutions ?? []}
          online={online}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
