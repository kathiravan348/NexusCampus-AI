import { AssignmentStatusSchema, type AssignmentStatus } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useAssignment,
  useAssignmentCourses,
  useAssignments,
  useSaveSubmission,
} from "@nexus/services";
import { Badge, Button, Card, EmptyState, Select } from "@nexus/ui-core";
import { Archive, CheckCircle2, FilePenLine, Lock } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ModuleFigures } from "../../app/ModuleFigures";
import { LastSynced } from "../../app/LastSynced";
import { Pager, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { AssignmentView } from "./AssignmentView";

const icons = { draft: FilePenLine, published: CheckCircle2, closed: Lock, archived: Archive };

/** The choice for the courses the viewer teaches. */
const MINE = "mine";

export function AssignmentsPage() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const dateOptions = { locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale, timeZone };
  const save = useSaveSubmission();
  const [params] = useSearchParams();
  const openId = params.get("assignment");
  const [status, setStatus] = useState<AssignmentStatus | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const paging = usePageState();
  const courses = useAssignmentCourses();
  const all = courses.data?.items ?? [];
  // Who teaches some of the courses they see starts with those.
  const some = all.some((row) => row.taught) && all.some((row) => !row.taught);
  const course = chosen ?? (some ? MINE : "");
  const assignments = useAssignments(
    {
      page: paging.page,
      pageSize: paging.pageSize,
      ...(status ? { status } : {}),
      ...(course === MINE ? { mine: "true" } : course ? { courseSpaceId: course } : {}),
    },
    courses.data !== undefined || courses.isError,
  );
  const visible = assignments.data?.items ?? [];
  const listed = visible.find((row) => row.id === openId);
  // A link can name an assignment that is not on the page that is shown.
  const linked = useAssignment(listed ? null : openId);
  const selected = listed ?? (openId === null ? undefined : linked.data);
  const titles = new Map(all.map((row) => [row.id, row.title]));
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
      ) : assignments.isPending || (openId !== null && linked.isLoading) ? (
        <p role="status">{t("common.loading")}</p>
      ) : assignments.isError && !assignments.data ? (
        <EmptyState
          tone="error"
          title={t("common.error")}
          action={<Button onClick={() => void assignments.refetch()}>{t("common.retry")}</Button>}
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <Select
              label={t("m32.list.filter")}
              value={status ?? "all"}
              onChange={(e) => {
                paging.setPage(1);
                setStatus(
                  AssignmentStatusSchema.options.find((one) => one === e.target.value) ?? null,
                );
              }}
              options={[
                { value: "all", label: t("m32.list.all") },
                ...AssignmentStatusSchema.options.map((value) => ({
                  value,
                  label: t(`m32.status.${value}`),
                })),
              ]}
              containerClassName="w-full sm:w-56"
            />
            {all.length > 1 && (
              <Select
                label={t("m32.list.course")}
                value={course}
                onChange={(e) => {
                  paging.setPage(1);
                  setChosen(e.target.value);
                }}
                options={[
                  ...(some ? [{ value: MINE, label: t("m32.list.myCourses") }] : []),
                  { value: "", label: t("m32.list.allCourses") },
                  ...all.map((row) => ({ value: row.id, label: row.title })),
                ]}
                containerClassName="w-full sm:w-72"
              />
            )}
          </div>
          {visible.length === 0 && <EmptyState title={t("m32.list.empty")} />}
          <ul className="grid gap-3 md:grid-cols-2">
            {visible.map((a) => {
              const Icon = icons[a.status];
              return (
                <li key={a.id} className="min-w-0">
                  <Card
                    headingAs="h2"
                    title={
                      <Link
                        className="break-words underline"
                        to={{ search: new URLSearchParams({ assignment: a.id }).toString() }}
                      >
                        {a.title}
                      </Link>
                    }
                  >
                    {titles.has(a.courseSpaceId) && (
                      <p className="break-words text-body-sm text-text-secondary">
                        {titles.get(a.courseSpaceId)}
                      </p>
                    )}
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
          <Pager state={paging} data={assignments.data} loading={assignments.isFetching} />
        </div>
      )}
    </div>
  );
}

export default AssignmentsPage;
