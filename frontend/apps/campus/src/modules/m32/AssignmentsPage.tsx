import { AssignmentStatusSchema } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useAssignments, useCourseSpaces, useSaveSubmission } from "@nexus/services";
import { Badge, Button, Card, EmptyState, Select } from "@nexus/ui-core";
import { Archive, CheckCircle2, FilePenLine, Lock } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ModuleFigures } from "../../app/ModuleFigures";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";
import { AssignmentView } from "./AssignmentView";

const icons = { draft: FilePenLine, published: CheckCircle2, closed: Lock, archived: Archive };

export function AssignmentsPage() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const dateOptions = { locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale, timeZone };
  const assignments = useAssignments();
  const spaces = useCourseSpaces();
  const save = useSaveSubmission();
  const [params] = useSearchParams();
  const [status, setStatus] = useState("all");
  const all = assignments.data?.items ?? [];
  const selected = all.find((row) => row.id === params.get("assignment"));
  const visible = all.filter((row) => status === "all" || row.status === status);
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m32.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m32.page.intro")}</p>
        <LastSynced updatedAt={assignments.dataUpdatedAt} />
      </header>
      <ModuleFigures moduleId="M32" />
      {selected ? (
        <AssignmentView key={selected.id} assignment={selected} save={save} />
      ) : assignments.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : assignments.isError && !assignments.data ? (
        <EmptyState
          tone="error"
          title={t("common.error")}
          action={<Button onClick={() => void assignments.refetch()}>{t("common.retry")}</Button>}
        />
      ) : (
        <div className="space-y-4">
          <Select
            label={t("m32.list.filter")}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            options={[
              { value: "all", label: t("m32.list.all") },
              ...AssignmentStatusSchema.options.map((value) => ({
                value,
                label: t(`m32.status.${value}`),
              })),
            ]}
            containerClassName="w-full sm:max-w-xs"
          />
          {visible.length === 0 && <EmptyState title={t("m32.list.empty")} />}
          {[...new Set(visible.map((a) => a.courseSpaceId))].map((id) => (
            <section key={id} className="space-y-2">
              <h2 className="break-words text-section-title font-semibold">
                {spaces.data?.items.find((space) => space.id === id)?.title ?? id}
              </h2>
              <ul className="grid gap-3 md:grid-cols-2">
                {visible
                  .filter((a) => a.courseSpaceId === id)
                  .map((a) => {
                    const Icon = icons[a.status];
                    return (
                      <li key={a.id} className="min-w-0">
                        <Card
                          headingAs="h3"
                          title={
                            <Link
                              className="break-words underline"
                              to={{ search: new URLSearchParams({ assignment: a.id }).toString() }}
                            >
                              {a.title}
                            </Link>
                          }
                        >
                          <p>{t("m32.item.due", { time: formatDateTime(a.dueAt, dateOptions) })}</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Badge tone="info">
                              <Icon aria-hidden="true" className="size-4" />
                              {t(`m32.status.${a.status}`)}
                            </Badge>
                            {a.groupWork && <Badge tone="neutral">{t("m32.item.group")}</Badge>}
                            {a.peerReview && <Badge tone="neutral">{t("m32.item.peer")}</Badge>}
                          </div>
                        </Card>
                      </li>
                    );
                  })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

export default AssignmentsPage;
