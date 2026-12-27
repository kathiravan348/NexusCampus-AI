import type { Exam, ExamPaper, ExamStatus } from "@nexus/contracts";
import {
  formatDate,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  ApiRequestError,
  useClassGroups,
  useExamCheck,
  useExams,
  useExamPapers,
  useRooms,
  useSubjectOfferingsByIds,
  useSubjects,
  useTenant,
} from "@nexus/services";
import { Badge, Button, Card, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Pager, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { todayIn } from "../m02/accessShared";
import { ExamActions } from "./ExamActions";
import { ExamDialog } from "./ExamDialog";
import { ExamPrints } from "./ExamPrints";
import { PaperActions } from "./PaperActions";
import { PaperDialog } from "./PaperDialog";

const statusKeys: Record<ExamStatus, MessageKey> = {
  planned: "m21.status.planned",
  scheduled: "m21.status.scheduled",
  running: "m21.status.running",
  results_pending: "m21.status.resultsPending",
  published: "m21.status.published",
};

export function readState(query: { data: unknown; error: unknown }): MessageKey | null {
  if (query.error instanceof ApiRequestError && query.error.status === 403) {
    return "common.shell.forbiddenTitle";
  }
  if (query.data) return null;
  return query.error ? "common.error" : "common.loading";
}

/** The exam people ask about: the one that runs, else the next one, else the last one held. */
export function currentExam(exams: readonly Exam[], today: string): Exam | undefined {
  const running = exams.find((row) => row.status === "running");
  const ahead = exams
    .filter((row) => row.endsOn >= today && row.status !== "published")
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const newest = [...exams].sort((a, b) => b.startsOn.localeCompare(a.startsOn));
  return running ?? ahead[0] ?? newest[0];
}

export function useExamSelection() {
  const { timeZone } = useRuntime();
  const exams = useExams();
  const [params, setParams] = useSearchParams();
  const items = exams.data?.items ?? [];
  const selected =
    items.find((row) => row.id === params.get("exam")) ?? currentExam(items, todayIn(timeZone));
  const choose = (id: string) => {
    const next = new URLSearchParams(params);
    next.set("exam", id);
    setParams(next);
  };
  return { exams, items, selected, choose };
}

/** Subject and class of the papers on the screen, by subject offering. */
export function usePaperNames(papers: readonly ExamPaper[] | undefined) {
  const subjects = useSubjects();
  const groups = useClassGroups();
  const offerings = useSubjectOfferingsByIds((papers ?? []).map((row) => row.subjectOfferingId));
  const names = new Map(
    readState(subjects) ? [] : subjects.data?.items.map((row) => [row.id, row.name]),
  );
  const rows = readState(offerings) ? [] : (offerings.data ?? []);
  const groupNames = new Map(groups.data?.items.map((row) => [row.id, row.name]));
  return {
    names: new Map(rows.map((row) => [row.id, names.get(row.subjectId)])),
    classOf: new Map(rows.map((row) => [row.id, groupNames.get(row.classGroupId)])),
  };
}

export function useExamFormats() {
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return {
    day: (value: string) => formatDate(value, { locale: safeLocale }),
    issued: (value: string) => formatDate(value, { locale: safeLocale, timeZone }),
    number: (value: number) => formatNumber(value, safeLocale),
  };
}

export function paperTime(paper: Pick<ExamPaper, "start" | "end">, t: ReturnType<typeof useText>) {
  return t("m21.schedule.times", {
    startHour: Number(paper.start.slice(0, 2)),
    startMinute: Number(paper.start.slice(3, 5)),
    endHour: Number(paper.end.slice(0, 2)),
    endMinute: Number(paper.end.slice(3, 5)),
  });
}

export interface ScheduleTabProps {
  readonly canManage: boolean;
  readonly canPrint: boolean;
}

export function ScheduleTab({ canManage, canPrint }: ScheduleTabProps) {
  const t = useText();
  const online = useOnline();
  const institutions = useTenant().data?.institutions ?? [];
  const [examForm, setExamForm] = useState<Exam | "new" | null>(null);
  const [paperForm, setPaperForm] = useState<ExamPaper | "new" | null>(null);
  const { exams, items, selected, choose } = useExamSelection();
  const papers = useExamPapers(selected?.id ?? null);
  const paging = usePageState(selected?.id);
  const { names, classOf } = usePaperNames(papers.data?.items);
  const check = useExamCheck(canManage && online ? (selected?.id ?? null) : null);
  const rooms = useRooms();
  const roomNames = new Map(rooms.data?.items.map((room) => [room.id, room.name]));
  const { day, number } = useExamFormats();
  const examState = readState(exams);
  const nameOf = (paper: ExamPaper) =>
    names.get(paper.subjectOfferingId) ?? t("m21.revaluation.paper");
  const labelOf = (paper: ExamPaper) =>
    [classOf.get(paper.subjectOfferingId), nameOf(paper), day(paper.date)]
      .filter(Boolean)
      .join(" · ");
  const addExam = canManage && (
    <Button disabled={!online} onClick={() => setExamForm("new")}>
      {t("m21.setup.addExam")}
    </Button>
  );
  const examDialog = examForm !== null && (
    <ExamDialog
      exam={examForm === "new" ? null : examForm}
      institutions={institutions}
      online={online}
      onClose={() => setExamForm(null)}
      onSaved={(row) => {
        setExamForm(null);
        choose(row.id);
      }}
    />
  );
  if (examState || !selected) {
    return (
      <div className="space-y-4">
        <p role="status">{t(examState ?? "m21.schedule.empty")}</p>
        {!examState && addExam}
        {examDialog}
      </div>
    );
  }
  const paperState = readState(papers);
  const from = (paging.page - 1) * paging.pageSize;

  return (
    <section className="min-w-0 space-y-4 break-words">
      {addExam}
      <Select
        className="min-h-11"
        label={t("m21.tickets.exam")}
        value={selected.id}
        options={items.map((exam) => ({ value: exam.id, label: exam.name }))}
        onChange={(event) => choose(event.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <span>
          {t("m21.schedule.dates", { start: day(selected.startsOn), end: day(selected.endsOn) })}
        </span>
        <Badge tone="info">{t(statusKeys[selected.status])}</Badge>
      </div>
      {canManage && (
        <ExamActions
          key={`${selected.id}.${selected.status}`}
          exam={selected}
          online={online}
          onEdit={() => setExamForm(selected)}
          onAddPaper={() => setPaperForm("new")}
        />
      )}
      <Card title={t("m21.schedule.papers")}>
        {paperState || !papers.data?.items.length ? (
          <p role="status">{t(paperState ?? "m21.schedule.noPapers")}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {papers.data.items.slice(from, from + paging.pageSize).map((paper) => (
              <li
                key={paper.id}
                className="min-w-0 space-y-1 rounded-md border border-border-default p-3"
              >
                <h3 className="font-semibold">{nameOf(paper)}</h3>
                {classOf.get(paper.subjectOfferingId) && (
                  <p>{classOf.get(paper.subjectOfferingId)}</p>
                )}
                <p>
                  {day(paper.date)} · {paperTime(paper, t)}
                </p>
                <p>
                  {t("m21.schedule.rooms", {
                    rooms:
                      paper.roomIds
                        .map((id) => roomNames.get(id) ?? t("m21.seating.room"))
                        .join(", ") || t("m21.schedule.unassigned"),
                  })}
                </p>
                <p>{t("m21.schedule.maxMarks", { marks: number(paper.maxMarks) })}</p>
                {canManage &&
                  (selected.status === "planned" || selected.status === "scheduled") && (
                    <PaperActions
                      paper={paper}
                      name={labelOf(paper)}
                      check={check.data?.papers.find((row) => row.examPaperId === paper.id)}
                      planned={selected.status === "planned"}
                      online={online}
                      onEdit={() => setPaperForm(paper)}
                    />
                  )}
              </li>
            ))}
          </ul>
        )}
        <Pager
          state={paging}
          data={papers.data && { total: papers.data.items.length }}
          loading={false}
        />
      </Card>
      {canPrint && (
        <ExamPrints
          key={selected.id}
          exam={selected}
          papers={papers.data?.items ?? []}
          labelOf={labelOf}
          day={day}
        />
      )}
      {examDialog}
      {paperForm !== null && (
        <PaperDialog
          exam={selected}
          paper={paperForm === "new" ? null : paperForm}
          online={online}
          onClose={() => setPaperForm(null)}
        />
      )}
    </section>
  );
}
