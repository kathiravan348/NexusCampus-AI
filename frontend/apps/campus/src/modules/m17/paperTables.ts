import type { AttendancePaper, AttendancePaperInput, AttendanceStatus } from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n";
import type { XlsxCell } from "../../app/xlsx";

export const STATUS_LABEL: Record<AttendanceStatus, MessageKey> = {
  present: "m17.mark.present",
  absent: "m17.mark.absent",
  late: "m17.mark.late",
  excused: "m17.mark.excused",
  on_leave: "m17.mark.onLeave",
  remote: "m17.mark.remote",
};
/** Very short codes for the narrow columns of a register; the paper explains them. */
export const STATUS_CODE: Record<AttendanceStatus, MessageKey> = {
  present: "m17.paperCode.present",
  absent: "m17.paperCode.absent",
  late: "m17.paperCode.late",
  excused: "m17.paperCode.excused",
  on_leave: "m17.paperCode.onLeave",
  remote: "m17.paperCode.remote",
};
export const STATUSES = Object.keys(STATUS_LABEL) as AttendanceStatus[];
/** Session columns that fit beside the names on an A4 page. */
const PER_TABLE = 16;

export interface PaperTable {
  readonly head: readonly string[];
  readonly rows: readonly (readonly XlsxCell[])[];
}
type Row = AttendancePaper["rows"][number];

/** One decimal, rounded down: 74.96 must not read as 75 on a list of learners below 75. */
export function percentOf({ attended, counted }: Pick<Row, "attended" | "counted">): number | null {
  return counted === 0 ? null : Math.floor((attended * 1000) / counted) / 10;
}

/** The tables of one paper. On paper a register is cut into parts that fit; in Excel it is one table. */
export function paperTables(
  kind: AttendancePaperInput["kind"],
  paper: AttendancePaper,
  t: (key: MessageKey) => string,
  formatDay: (date: string, long: boolean) => string,
  output: AttendancePaperInput["output"],
): PaperTable[] {
  const totals = {
    head: [
      ...STATUSES.map((status) => t(STATUS_LABEL[status])),
      t("m17.paper.attended"),
      t("m17.paper.counted"),
      t("m17.paper.percent"),
    ],
    of: (row: Row): XlsxCell[] => [
      ...STATUSES.map((status) => row.statuses.filter((s) => s === status).length),
      row.attended,
      row.counted,
      percentOf(row),
    ],
  };
  const who = {
    head: [t("m17.paper.roll"), t("m17.paper.number"), t("m17.paper.learner")],
    of: (row: Row): XlsxCell[] => [row.rollNumber, row.learnerNumber, row.name],
  };
  const summary: PaperTable = {
    head: [...who.head, ...totals.head],
    rows: paper.rows.map((row) => [...who.of(row), ...totals.of(row)]),
  };
  if (kind === "shortage") return [summary];
  if (kind === "card") {
    const days: PaperTable = {
      head: [t("m17.paper.date"), t("m17.rollCall.status")],
      rows: paper.sessions.map((session, i) => {
        const status = paper.rows[0]?.statuses[i];
        return [
          [formatDay(session.date, true), session.start].filter(Boolean).join(" · "),
          status ? t(STATUS_LABEL[status]) : null,
        ];
      }),
    };
    return [summary, days];
  }
  const column = (s: AttendancePaper["sessions"][number]) =>
    [formatDay(s.date, output === "xlsx"), s.start].filter(Boolean).join(" ");
  const size = output === "xlsx" ? Math.max(1, paper.sessions.length) : PER_TABLE;
  const parts: PaperTable[] = [];
  for (let from = 0; from < paper.sessions.length; from += size) {
    parts.push({
      head: [...who.head, ...paper.sessions.slice(from, from + size).map(column)],
      rows: paper.rows.map((row) => [
        ...who.of(row),
        ...row.statuses
          .slice(from, from + size)
          .map((status) => (status ? t(STATUS_CODE[status]) : null)),
      ]),
    });
  }
  if (output === "print") return [...parts, summary];
  return parts.map((part) => ({
    head: [...part.head, ...totals.head],
    rows: part.rows.map((row, i) => [...row, ...totals.of(paper.rows[i]!)]),
  }));
}
