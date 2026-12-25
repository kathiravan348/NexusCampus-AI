import type { AttendancePaper } from "@nexus/contracts";
import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as xlsx from "../../app/xlsx";
import { persona, renderApp } from "../../test/renderApp";
import { percentOf, paperTables } from "./paperTables";
import { MODULES } from "../../app/modules";

const paper: AttendancePaper = {
  className: "Ten A",
  openSessions: 1,
  sessions: Array.from({ length: 20 }, (_, i) => ({
    id: `s${i}`,
    date: `2026-06-${String(i + 1).padStart(2, "0")}`,
    start: null,
  })),
  rows: [
    {
      learnerId: "l1",
      name: "Meena",
      learnerNumber: "N1",
      rollNumber: "1",
      statuses: Array.from({ length: 20 }, (_, i) => (i === 0 ? null : i < 5 ? "absent" : "late")),
      attended: 15,
      counted: 19,
    },
  ],
};

describe("paperTables", () => {
  it("cuts a printed register into parts and keeps one table in Excel", () => {
    const day = (date: string) => date.slice(8);
    const printed = paperTables("register", paper, (key) => key, day, "print");
    expect(printed.map((table) => table.head.length)).toEqual([3 + 16, 3 + 4, 3 + 9]);
    const [sheet, ...rest] = paperTables("register", paper, (key) => key, day, "xlsx");
    expect(rest).toEqual([]);
    expect(sheet!.head).toHaveLength(3 + 20 + 9);
    expect(sheet!.rows[0]!.slice(-9)).toEqual([0, 4, 15, 0, 0, 0, 15, 19, 78.9]);
    const [, days] = paperTables("card", paper, (key) => key, day, "print");
    expect(days!.rows.slice(0, 2)).toEqual([
      ["01", null],
      ["02", "m17.mark.absent"],
    ]);
  });

  it("never rounds a percentage up to the limit", () => {
    expect(percentOf({ attended: 7499, counted: 10000 })).toBe(74.9);
    expect(percentOf({ attended: 0, counted: 0 })).toBeNull();
  });
});

describe("AttendancePapers", () => {
  afterEach(() => vi.restoreAllMocks());
  const closed = () =>
    mockDb.attendanceSessions
      .filter((s) => s.tenantId === TENANT.riverside && s.classGroupId && s.status !== "open")
      .sort((a, b) => b.date.localeCompare(a.date))[0]!;
  const open = async () => {
    renderApp("/attendance?group=" + closed().classGroupId, {
      as: persona(TENANT.riverside, "teacher"),
      modules: MODULES,
    });
    return screen.findByRole("combobox", { name: "Paper" });
  };

  it("prints a private register and removes it afterwards", async () => {
    let printed = "";
    vi.spyOn(window, "print").mockImplementation(() => {
      printed = document.querySelector("[data-print-active]")?.textContent ?? "";
    });
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Print or save as PDF" }));
    expect(await screen.findByText("Attendance paper ready.")).toBeVisible();
    expect(printed).toContain("Monthly register");
    expect(printed).toContain("Confidential");
    expect(printed).toContain("Percentage");
    await waitFor(() => expect(document.querySelector("[data-print-only]")).toBeNull());
  });

  it("downloads a card for the chosen learner only", async () => {
    const download = vi.spyOn(xlsx, "downloadXlsx").mockImplementation(() => undefined);
    fireEvent.change(await open(), { target: { value: "card" } });
    const excel = screen.getByRole("button", { name: "Download Excel" });
    expect(excel).toBeDisabled();
    const learner = await screen.findByRole("combobox", { name: "Learner" });
    await waitFor(() => expect(within(learner).getAllByRole("option").length).toBeGreaterThan(1));
    const options = within(learner).getAllByRole<HTMLOptionElement>("option");
    fireEvent.change(learner, { target: { value: options.at(-1)!.value } });
    fireEvent.click(excel);
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, rows] = download.mock.calls[0]!;
    expect(name).toBe(`attendance-card-${closed().date.slice(0, 7)}`);
    const head = rows.findIndex((row) => row[0] === "Roll number");
    expect(rows[head + 1]![2]).toBeTruthy();
    expect(rows[head + 2]).toEqual([]);
  });

  it("says when nobody is short instead of making an empty list", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    for (const mark of mockDb.attendanceMarks) {
      mark.status = "present";
      mark.minutesLate = null;
    }
    fireEvent.change(await open(), { target: { value: "shortage" } });
    fireEvent.click(screen.getByRole("button", { name: "Print or save as PDF" }));
    expect(await screen.findByText("No learner is below this percentage.")).toBeVisible();
    expect(print).not.toHaveBeenCalled();
  });
});
