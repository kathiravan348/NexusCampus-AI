import type { GradebookPaper, GradebookPaperInput, SubjectResult } from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n";
import type { PaperTable } from "../../app/PaperTables";
import type { XlsxCell } from "../../app/xlsx";

/** Columns that fit beside the names on an A4 page. */
const PER_TABLE = 7;
/** Explained on the paper by `m20.paper.codes`. */
const CODES = { absent: "AB", unmarked: "NM", not_enrolled: "NE" } as const;

type Row = GradebookPaper["rows"][number];
type Text = (key: MessageKey, values?: Record<string, string | number>) => string;

const star = (result: SubjectResult) => (result.incomplete ? "*" : "");

/** The tables of one paper. On paper a wide one is cut into parts that fit; in Excel it is one table. */
export function paperTables(
  kind: GradebookPaperInput["kind"],
  paper: GradebookPaper,
  t: Text,
  formatNumber: (value: number) => string,
  output: GradebookPaperInput["output"],
): PaperTable[] {
  const whoHead = [t("m20.paper.roll"), t("m20.paper.number"), t("m20.paper.learner")];
  const who = (row: Row): XlsxCell[] => [row.rollNumber, row.learnerNumber, row.name];
  if (kind === "blank") {
    const max = formatNumber(paper.assessments[0]?.maxMarks ?? 0);
    return [
      {
        head: [
          ...whoHead,
          t("m20.paper.marksOf", { max }),
          t("m20.paper.absent"),
          t("m20.paper.remark"),
        ],
        rows: paper.rows.map((row) => [...who(row), "", "", ""]),
      },
    ];
  }
  const excel = output === "xlsx";
  let head: string[];
  let cellsOf: (row: Row) => XlsxCell[];
  if (kind === "marks") {
    head = [
      ...paper.assessments.map(({ name, maxMarks, weightPercent }) =>
        t("m20.paper.of", {
          name,
          max: formatNumber(maxMarks),
          weight: formatNumber(weightPercent),
        }),
      ),
      t("m20.paper.percent"),
      t("m20.paper.grade"),
      ...(excel ? [t("m20.paper.incomplete")] : []),
    ];
    cellsOf = (row) => [
      ...row.cells.map(({ state, marks }) => (state === "marked" ? marks : CODES[state])),
      ...row.results.flatMap((result): XlsxCell[] =>
        excel ? [result.percent, result.grade, star(result)] : [printed(result), result.grade],
      ),
    ];
  } else if (excel) {
    head = [
      ...paper.subjects.flatMap(({ name }) => [
        `${name} – ${t("m20.paper.percent")}`,
        `${name} – ${t("m20.paper.grade")}`,
      ]),
      t("m20.paper.incomplete"),
    ];
    cellsOf = (row) => [
      ...row.results.flatMap(({ percent, grade }): XlsxCell[] => [percent, grade]),
      paper.subjects
        .filter((_, index) => row.results[index]?.incomplete)
        .map(({ name }) => name)
        .join(", "),
    ];
  } else {
    head = paper.subjects.map(({ name }) => name);
    cellsOf = (row) =>
      row.results.map((result) => [printed(result), result.grade].filter(Boolean).join(" · "));
  }

  function printed(result: SubjectResult): string {
    return (result.percent === null ? "–" : `${formatNumber(result.percent)}%`) + star(result);
  }

  const size = excel ? Math.max(1, head.length) : PER_TABLE;
  const tables: PaperTable[] = [];
  for (let from = 0; from < head.length; from += size) {
    tables.push({
      head: [...whoHead, ...head.slice(from, from + size)],
      rows: paper.rows.map((row) => [...who(row), ...cellsOf(row).slice(from, from + size)]),
    });
  }
  return tables;
}
