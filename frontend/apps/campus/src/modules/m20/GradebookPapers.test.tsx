import type { GradebookPaper } from "@nexus/contracts";
import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import * as xlsx from "../../app/xlsx";
import { persona, renderApp } from "../../test/renderApp";
import { paperTables } from "./paperTables";

const TEN = TENANT.littleSteps;
const names = ["Art", "Biology", "Chemistry", "Drama", "English", "French", "Geography", "Hindi"];
const row = { learnerId: "l1", name: "Meena", learnerNumber: "N1", rollNumber: "1" };
const zero = { percent: 0, grade: "B", incomplete: false };
const paper: GradebookPaper = {
  className: "Ten A",
  openAssessments: 1,
  assessments: ["Zero", "Away", "Later", "Before"].map((name) => ({
    id: name,
    name,
    maxMarks: 20,
    weightPercent: 25,
    dueOn: null,
  })),
  subjects: names.map((name) => ({ subjectOfferingId: name, name })),
  rows: [
    {
      ...row,
      cells: [
        { state: "marked", marks: 0 },
        { state: "absent", marks: null },
        { state: "unmarked", marks: null },
        { state: "not_enrolled", marks: null },
      ],
      results: names.map((_, i) => (i === 1 ? { ...zero, percent: null, grade: null } : zero)),
    },
  ],
};
const tables = (kind: "blank" | "marks" | "result", of: GradebookPaper, output: "print" | "xlsx") =>
  paperTables(kind, of, (key) => key, String, output);

describe("paperTables", () => {
  it("tells a zero, an absence, a missing mark and a late joiner apart", () => {
    const one = {
      ...paper,
      subjects: paper.subjects.slice(0, 1),
      rows: [{ ...paper.rows[0]!, results: [{ ...zero, incomplete: true }] }],
    };
    expect(tables("marks", one, "print")[0]!.rows[0]!.slice(3)).toEqual([
      0,
      "AB",
      "NM",
      "NE",
      "0%*",
      "B",
    ]);
    expect(tables("marks", one, "xlsx")[0]!.rows[0]!.slice(-3)).toEqual([0, "B", "*"]);
  });

  it("cuts a printed result sheet into parts and keeps one table in Excel", () => {
    expect(tables("result", paper, "print").map((table) => table.head.length)).toEqual([10, 4]);
    expect(tables("result", paper, "print")[0]!.rows[0]!.slice(3, 5)).toEqual(["0% · B", "–"]);
    const [sheet, ...rest] = tables("result", paper, "xlsx");
    expect(rest).toEqual([]);
    expect(sheet!.head).toHaveLength(3 + 16 + 1);
    expect(sheet!.rows[0]).toHaveLength(3 + 16 + 1);
  });
});

describe("GradebookPapers", () => {
  afterEach(() => vi.restoreAllMocks());
  const open = async () => {
    const marked = mockDb.assessments.find(
      (item) =>
        item.tenantId === TEN && mockDb.markEntries.some((mark) => mark.assessmentId === item.id),
    )!;
    const { classGroupId } = mockDb.subjectOfferings.find(
      (item) => item.id === marked.subjectOfferingId,
    )!;
    renderApp(`/gradebook?group=${classGroupId}`, { as: persona(TEN, "admin"), modules: MODULES });
    return screen.findByRole("combobox", { name: "Paper" });
  };

  it("prints a private blank sheet and removes it afterwards", async () => {
    let printed = "";
    vi.spyOn(window, "print").mockImplementation(() => {
      printed = document.querySelector("[data-print-active]")?.textContent ?? "";
    });
    fireEvent.change(await open(), { target: { value: "blank" } });
    fireEvent.click(screen.getByRole("button", { name: "Print or save as PDF" }));
    expect(await screen.findByText("The paper is ready.")).toBeVisible();
    expect(printed).toContain("Blank mark sheet");
    expect(printed).toContain("Confidential");
    expect(printed).toContain("Teacher, signature and date");
    await waitFor(() => expect(document.querySelector("[data-print-only]")).toBeNull());
  });

  it("downloads the class result sheet", async () => {
    const download = vi.spyOn(xlsx, "downloadXlsx").mockImplementation(() => undefined);
    fireEvent.change(await open(), { target: { value: "result" } });
    fireEvent.click(screen.getByRole("button", { name: "Download Excel" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, rows] = download.mock.calls[0]!;
    expect(name).toBe("gradebook-result");
    const head = rows.findIndex((cells) => cells[0] === "Roll number");
    expect(rows[head + 1]![2]).toBeTruthy();
  });
});
