import type { ExamPrint, ExamPrintInput } from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n";
import type { PaperTable } from "../../app/PaperTables";
import type { XlsxCell } from "../../app/xlsx";

type Text = (key: MessageKey) => string;
export type Row = ExamPrint["rows"][number];
type Day = (date: string) => string;

const TICKET_HEAD: readonly MessageKey[] = [
  "m21.setup.subject",
  "m21.setup.date",
  "m21.print.time",
  "m21.seating.room",
  "m21.print.seat",
];

/** The papers of one learner: subject, day, time, room and seat. */
export function ticketTable(row: Row, print: ExamPrint, t: Text, day: Day): PaperTable {
  const papers = new Map(print.papers.map((paper) => [paper.id, paper]));
  return {
    head: TICKET_HEAD.map(t),
    rows: row.seats.map(({ examPaperId, roomName, seatLabel }): XlsxCell[] => {
      const paper = papers.get(examPaperId)!;
      return [
        paper.subjectName,
        day(paper.date),
        `${paper.start}–${paper.end}`,
        roomName,
        seatLabel,
      ];
    }),
  };
}

/** The seats of one paper by room; an attendance sheet has room to sign. */
export function roomTables(
  kind: Exclude<ExamPrintInput["kind"], "tickets">,
  print: ExamPrint,
  t: Text,
): (PaperTable & { readonly room: string })[] {
  const rooms = new Map<string, Row[]>();
  for (const row of print.rows) {
    const room = row.seats[0]?.roomName ?? "";
    rooms.set(room, [...(rooms.get(room) ?? []), row]);
  }
  const attendance = kind === "attendance";
  return [...rooms].map(([room, rows]) => ({
    room,
    head: [
      t("m21.print.seat"),
      ...(attendance ? [t("m21.print.ticket")] : []),
      t("m21.print.number"),
      t("m21.print.learner"),
      ...(attendance ? [t("m21.print.signature")] : []),
    ],
    rows: rows.map((row): XlsxCell[] => [
      row.seats[0]?.seatLabel ?? null,
      ...(attendance ? [row.ticketNumber] : []),
      row.learnerNumber,
      row.name,
      ...(attendance ? [""] : []),
    ]),
  }));
}

/** One table for Excel. */
export function sheetRows(
  kind: ExamPrintInput["kind"],
  print: ExamPrint,
  t: Text,
  day: Day,
): XlsxCell[][] {
  if (kind === "tickets") {
    return [
      [t("m21.print.ticket"), t("m21.print.number"), t("m21.print.learner"), ...TICKET_HEAD.map(t)],
      ...print.rows.flatMap((row) =>
        ticketTable(row, print, t, day).rows.map((cells) => [
          row.ticketNumber,
          row.learnerNumber,
          row.name,
          ...cells,
        ]),
      ),
    ];
  }
  const tables = roomTables(kind, print, t);
  return [
    [t("m21.seating.room"), ...(tables[0]?.head ?? [])],
    ...tables.flatMap(({ room, rows }) => rows.map((cells) => [room, ...cells])),
  ];
}
