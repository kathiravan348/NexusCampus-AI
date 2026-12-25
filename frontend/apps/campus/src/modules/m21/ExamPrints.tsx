import {
  ExamPrintInputSchema,
  type Exam,
  type ExamPaper,
  type ExamPrint,
  type ExamPrintInput,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useExamPrint } from "@nexus/services";
import { Button, Card, Paper, printPaper, Select } from "@nexus/ui-core";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { PaperTables } from "../../app/PaperTables";
import { useRuntime } from "../../app/TenantRuntime";
import { downloadXlsx } from "../../app/xlsx";
import "./papers.css";
import { roomTables, sheetRows, ticketTable } from "./printTables";

const KINDS = ExamPrintInputSchema.shape.kind.options;

export interface ExamPrintsProps {
  readonly exam: Exam;
  readonly papers: readonly ExamPaper[];
  /** The paper as people know it: class, subject and day. */
  readonly labelOf: (paper: ExamPaper) => string;
  readonly day: (date: string) => string;
}

/** Hall tickets, seating chart or attendance sheet, printed (or as PDF) or as Excel (NEX-812). */
export function ExamPrints({ exam, papers, labelOf, day }: ExamPrintsProps) {
  const t = useText();
  const runtime = useRuntime();
  const action = useOnlineAction();
  const prepare = useExamPrint();
  const owner = useRef<HTMLElement>(null);
  const [kind, setKind] = useState<ExamPrintInput["kind"]>("tickets");
  const [chosen, setChosen] = useState("");
  const [empty, setEmpty] = useState(false);
  const [copy, setCopy] = useState<{ print: ExamPrint; kind: ExamPrintInput["kind"] }>();
  if (papers.length === 0) return null;
  const paper = papers.find((row) => row.id === chosen) ?? papers[0]!;

  /** The exam and, for one paper, its class, subject, day and time. */
  const about = (print: ExamPrint, of: ExamPrintInput["kind"]) => {
    const [only] = print.papers;
    if (of === "tickets" || !only) return [print.examName];
    const { className, subjectName, date, start, end } = only;
    return [print.examName, className, subjectName, day(date), `${start}–${end}`];
  };

  async function make(output: ExamPrintInput["output"]) {
    setEmpty(false);
    let nothing = false;
    const ok = await action.run(async () => {
      try {
        const print = await prepare.mutateAsync({
          kind,
          output,
          examId: exam.id,
          examPaperId: kind === "tickets" ? null : paper.id,
        });
        if (!owner.current) return;
        nothing = print.rows.length === 0;
        if (nothing) return;
        if (output === "print") {
          flushSync(() => setCopy({ print, kind }));
          await printPaper(owner.current);
          return;
        }
        downloadXlsx(`exam-${kind}`, [
          [t(`m21.print.${kind}`), ...about(print, kind)],
          [],
          ...sheetRows(kind, print, t, day),
        ]);
      } finally {
        prepare.reset();
        setCopy(undefined);
      }
    }, "m21.print.done");
    if (ok) setEmpty(nothing);
  }

  return (
    <section ref={owner}>
      <Card title={t("m21.print.title")}>
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label={t("m21.print.kind")}
              value={kind}
              options={KINDS.map((value) => ({ value, label: t(`m21.print.${value}`) }))}
              onChange={(e) => setKind(KINDS.find((v) => v === e.target.value) ?? "tickets")}
            />
            {kind !== "tickets" && (
              <Select
                label={t("m21.revaluation.paper")}
                value={paper.id}
                options={papers.map((row) => ({ value: row.id, label: labelOf(row) }))}
                onChange={(e) => setChosen(e.target.value)}
              />
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {(["print", "xlsx"] as const).map((output) => (
              <Button
                key={output}
                variant="secondary"
                className="min-h-11"
                disabled={action.disabled}
                onClick={() => void make(output)}
              >
                {t(output === "print" ? "m21.print.print" : "m21.print.excel")}
              </Button>
            ))}
          </div>
          {empty ? <p role="status">{t("m21.print.empty")}</p> : <ActionResult action={action} />}
        </div>
      </Card>
      {copy && (
        <Paper
          printOnly
          sensitive
          format="a4"
          heading={runtime.tenantName}
          logoUrl={runtime.logoUrl}
          locale={runtime.locale}
          className={`exam-paper exam-paper-${copy.kind}`}
        >
          <h1 className="text-page-title">{t(`m21.print.${copy.kind}`)}</h1>
          <p>{about(copy.print, copy.kind).join(" · ")}</p>
          {copy.kind === "tickets"
            ? copy.print.rows.map((row) => (
                <section key={row.learnerId} className="exam-paper-block space-y-2">
                  <h2 className="font-semibold">
                    {row.name} · {row.learnerNumber}
                  </h2>
                  <p>{t("m21.tickets.number", { number: row.ticketNumber ?? "–" })}</p>
                  <PaperTables tables={[ticketTable(row, copy.print, t, day)]} />
                </section>
              ))
            : roomTables(copy.kind, copy.print, t).map((table) => (
                <section key={table.room} className="exam-paper-block space-y-2">
                  <h2 className="font-semibold">
                    {t("m21.seating.room")}: {table.room}
                  </h2>
                  <PaperTables tables={[table]} />
                  {copy.kind === "attendance" && (
                    <p className="pt-8">{t("m21.print.invigilator")}: </p>
                  )}
                </section>
              ))}
        </Paper>
      )}
    </section>
  );
}
