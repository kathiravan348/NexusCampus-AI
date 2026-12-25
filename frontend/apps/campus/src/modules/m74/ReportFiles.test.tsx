import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const tab = async (name: string) => {
  fireEvent.mouseDown(await screen.findByRole("tab", { name }, T));
  return within(await screen.findByRole("list", { name }, T));
};
const start = (as: "admin" | "teacher" = "admin") =>
  renderApp("/reports", { as: persona(TENANT.riverside, as), modules: MODULES });

afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

describe("Report files (M74)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M74")?.load();
  }, 20_000);

  it("makes a file after asking and opens it from My runs", async () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    start();
    const reports = await tab("Reports");
    fireEvent.click(reports.getAllByRole("button", { name: "Export" })[0]!);
    const box = within(await screen.findByRole("dialog", { name: "Make a file?" }, T));
    fireEvent.change(box.getByRole("combobox", { name: "File type" }), {
      target: { value: "xlsx" },
    });
    fireEvent.click(box.getByRole("button", { name: "Export" }));
    expect(await screen.findByText("You find the file under My runs.", {}, T)).toBeVisible();
    expect(mockDb.reportRuns.at(-1)).toMatchObject({ format: "xlsx", status: "succeeded" });

    const runs = await tab("My runs");
    fireEvent.click(await runs.findByRole("button", { name: "Open the file" }, T));
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1), T);
    expect(opened).toHaveBeenCalledWith(
      expect.stringMatching(/^https:\/\/storage\.invalid\/files\//),
      "_blank",
      "noopener",
    );
    expect(document.body.innerHTML).not.toContain("storage.invalid");
  });

  it("prints a fresh report and clears private rows", async () => {
    let printed = "";
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      printed = document.querySelector("[data-print-active]")?.textContent ?? "";
    });
    start();
    const reports = await tab("Reports");
    fireEvent.click(reports.getAllByRole("button", { name: "Export" })[0]!);
    const box = within(await screen.findByRole("dialog", { name: "Make a file?" }, T));
    fireEvent.change(box.getByRole("combobox"), { target: { value: "print" } });
    fireEvent.click(box.getByRole("button", { name: "Print" }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1), T);
    expect(printed).toContain("Tuition");
    expect(printed).toContain("Confidential");
    await waitFor(() => expect(document.querySelector("[data-print-only]")).toBeNull());
    expect(mockDb.reportRuns.at(-1)?.format).toBe("screen");
  });
  it("warns when the report names people", async () => {
    mockDb.reportDefinitions = mockDb.reportDefinitions.map((row) =>
      row.datasetCode === "fee_collections"
        ? {
            ...row,
            datasetCode: "attendance_daily",
            columns: ["learnerDisplayName"],
            groupBy: [],
            filters: [],
            aggregates: [],
            sort: [],
          }
        : row,
    );
    start();
    const reports = await tab("Reports");
    fireEvent.click(reports.getAllByRole("button", { name: "Export" })[0]!);
    const box = within(await screen.findByRole("dialog", { name: "Make a file?" }, T));
    expect(box.getByText(/^This file names people/)).toBeVisible();
  });

  it("offers a teacher no export", async () => {
    start("teacher");
    const reports = await tab("Reports");
    expect(await reports.findByRole("button", { name: "Show results" }, T)).toBeVisible();
    expect(reports.queryByRole("button", { name: "Export" })).not.toBeInTheDocument();
  });
});
