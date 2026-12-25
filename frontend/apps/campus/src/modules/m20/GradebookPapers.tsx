import {
  GradebookPaperInputSchema,
  type Assessment,
  type GradebookPaper,
  type GradebookPaperInput,
  type GradingScheme,
} from "@nexus/contracts";
import { formatDate, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useGradebookPaper } from "@nexus/services";
import { Button, Card, Paper, printPaper, Select } from "@nexus/ui-core";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { PaperTables } from "../../app/PaperTables";
import { useRuntime } from "../../app/TenantRuntime";
import { downloadXlsx } from "../../app/xlsx";
import type { SubjectChoice } from "./AssessmentDialog";
import { paperTables } from "./paperTables";
import "./papers.css";

const KINDS = GradebookPaperInputSchema.shape.kind.options;

export interface GradebookPapersProps {
  readonly group: string;
  readonly subjects: readonly SubjectChoice[];
  readonly assessments: readonly Assessment[];
  readonly schemes: readonly GradingScheme[];
}

/** Blank mark sheet, marksheet of a subject or class result sheet, printed (or as PDF) or as Excel (NEX-811). */
export function GradebookPapers({ group, subjects, assessments, schemes }: GradebookPapersProps) {
  const t = useText();
  const runtime = useRuntime();
  const locale = isPseudoLocale(runtime.locale) ? SOURCE_LOCALE : runtime.locale;
  const action = useOnlineAction();
  const prepare = useGradebookPaper();
  const owner = useRef<HTMLElement>(null);
  const [kind, setKind] = useState<GradebookPaperInput["kind"]>("marks");
  const [subject, setSubject] = useState("");
  const [assessment, setAssessment] = useState("");
  const [scheme, setScheme] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);
  const [copy, setCopy] = useState<{ paper: GradebookPaper; input: GradebookPaperInput }>();
  if (assessments.length === 0) return null;

  const withWork = subjects.filter((row) =>
    assessments.some((item) => item.subjectOfferingId === row.id),
  );
  const subjectId = subject || withWork[0]?.id || null;
  const assessmentId = assessment || assessments[0]!.id;
  const schemeId = (scheme ?? schemes[0]?.id) || null;
  const nameOf = (id: string) => subjects.find((row) => row.id === id)?.name ?? "";
  const number = (value: number) => formatNumber(value, locale);
  const inputFor = (output: GradebookPaperInput["output"]) =>
    GradebookPaperInputSchema.safeParse({
      kind,
      output,
      classGroupId: group,
      assessmentId: kind === "blank" ? assessmentId : null,
      subjectOfferingId: kind === "marks" ? subjectId : null,
      gradingSchemeId: kind === "blank" ? null : schemeId,
    });
  const ready = inputFor("print").success;

  /** Class, subject, assessment and grading scheme: what the paper is about. */
  function about(paper: GradebookPaper, input: GradebookPaperInput): string[] {
    const [only] = paper.assessments;
    return [
      paper.className,
      ...(input.kind === "result" ? [] : paper.subjects.map((row) => row.name)),
      ...(input.kind === "blank" && only
        ? [only.name, ...(only.dueOn ? [formatDate(only.dueOn, { locale, timeZone: "UTC" })] : [])]
        : []),
      ...schemes.filter((row) => row.id === input.gradingSchemeId).map((row) => row.name),
    ];
  }

  async function make(output: GradebookPaperInput["output"]) {
    const input = inputFor(output);
    if (!input.success) return;
    setEmpty(false);
    let nothing = false;
    const ok = await action.run(async () => {
      try {
        const paper = await prepare.mutateAsync(input.data);
        if (!owner.current) return;
        nothing = paper.rows.length === 0;
        if (nothing) return;
        if (output === "print") {
          flushSync(() => setCopy({ paper, input: input.data }));
          await printPaper(owner.current);
          return;
        }
        downloadXlsx(`gradebook-${kind}`, [
          [t(`m20.paper.${kind}`), ...about(paper, input.data)],
          ...(kind === "blank" ? [] : [[t("m20.paper.rule")]]),
          ...(kind === "marks" ? [[t("m20.paper.codes")]] : []),
          ...(kind !== "blank" && paper.openAssessments
            ? [[t("m20.paper.open", { count: paper.openAssessments })]]
            : []),
          ...paperTables(kind, paper, t, number, output).flatMap(({ head, rows }) => [
            [],
            head,
            ...rows,
          ]),
        ]);
      } finally {
        prepare.reset();
        setCopy(undefined);
      }
    }, "m20.paper.done");
    if (ok) setEmpty(nothing);
  }

  return (
    <section ref={owner}>
      <Card title={t("m20.paper.title")}>
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Select
              label={t("m20.paper.kind")}
              value={kind}
              options={KINDS.map((value) => ({ value, label: t(`m20.paper.${value}`) }))}
              onChange={(e) => setKind(KINDS.find((v) => v === e.target.value) ?? "marks")}
            />
            {kind === "blank" && (
              <Select
                label={t("m20.paper.assessment")}
                value={assessmentId}
                options={assessments.map((row) => ({
                  value: row.id,
                  label: `${nameOf(row.subjectOfferingId)} · ${row.name}`,
                }))}
                onChange={(e) => setAssessment(e.target.value)}
              />
            )}
            {kind === "marks" && (
              <Select
                label={t("m20.setup.subject")}
                value={subjectId ?? ""}
                options={withWork.map((row) => ({ value: row.id, label: row.name }))}
                onChange={(e) => setSubject(e.target.value)}
              />
            )}
            {kind !== "blank" && (
              <Select
                label={t("m20.weights.scheme")}
                value={schemeId ?? ""}
                options={[
                  { value: "", label: t("m20.weights.noScheme") },
                  ...schemes.map((row) => ({ value: row.id, label: row.name })),
                ]}
                onChange={(e) => setScheme(e.target.value)}
              />
            )}
          </div>
          {kind !== "blank" && (
            <p className="text-body-sm text-text-secondary">{t("m20.paper.rule")}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {(["print", "xlsx"] as const).map((output) => (
              <Button
                key={output}
                variant="secondary"
                className="min-h-11"
                disabled={!ready || action.disabled}
                onClick={() => void make(output)}
              >
                {t(output === "print" ? "m20.paper.print" : "m20.paper.excel")}
              </Button>
            ))}
          </div>
          {empty ? <p role="status">{t("m20.paper.empty")}</p> : <ActionResult action={action} />}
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
          className={
            copy.input.kind === "blank"
              ? "gradebook-paper gradebook-paper-blank"
              : "gradebook-paper"
          }
        >
          <h1 className="text-page-title">{t(`m20.paper.${copy.input.kind}`)}</h1>
          <p>{about(copy.paper, copy.input).join(" · ")}</p>
          {copy.input.kind !== "blank" && <p>{t("m20.paper.rule")}</p>}
          {copy.input.kind === "marks" && <p>{t("m20.paper.codes")}</p>}
          {copy.input.kind !== "blank" && copy.paper.openAssessments > 0 && (
            <p>{t("m20.paper.open", { count: copy.paper.openAssessments })}</p>
          )}
          <PaperTables tables={paperTables(copy.input.kind, copy.paper, t, number, "print")} />
          {copy.input.kind === "blank" && <p className="pt-10">{t("m20.paper.sign")}: </p>}
        </Paper>
      )}
    </section>
  );
}
