import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const start = async () => {
  renderApp("/reports", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  return within(await screen.findByRole("list", { name: "Reports" }, T));
};
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
type Box = Awaited<ReturnType<typeof dialog>>;
const choose = (box: Box, name: string, value: string) =>
  fireEvent.change(box.getByRole("combobox", { name }), { target: { value } });
const cardOf = async (list: ReturnType<typeof within>, name: string) =>
  within((await list.findByRole("heading", { name }, T)).closest("li")!);

afterEach(() => {
  resetMockDb();
});

describe("Making reports (M74)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M74")?.load();
  }, 20_000);

  it("makes, runs, changes and deletes one's own report", async () => {
    const list = await start();
    const before = mockDb.reportDefinitions.length;
    fireEvent.click(await screen.findByRole("button", { name: "New report" }, T));
    const box = await dialog("New report");
    const save = box.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    choose(box, "Data", "enrolment_summary");
    fireEvent.change(box.getByRole("textbox", { name: "Name of the report" }), {
      target: { value: "Places" },
    });
    expect(save).toBeDisabled();
    choose(box, "Class", "show");
    choose(box, "Learners", "sum");
    // A class is text, so it cannot be added up.
    expect(
      within(box.getByRole("combobox", { name: "Class" })).queryByRole("option", { name: "Sum" }),
    ).not.toBeInTheDocument();
    fireEvent.click(save);
    const card = await cardOf(list, "Places");
    expect(mockDb.reportDefinitions.at(-1)).toMatchObject({
      visibility: "private",
      groupBy: ["classGroup"],
      aggregates: [{ field: "learnerCount", fn: "sum" }],
    });
    fireEvent.click(card.getByRole("button", { name: "Show results" }));
    expect(await card.findByRole("cell", { name: "Class B" }, T)).toBeVisible();

    fireEvent.click(card.getByRole("button", { name: "Edit" }));
    const edit = await dialog("Edit this report");
    expect(edit.queryByRole("combobox", { name: "Data" })).not.toBeInTheDocument();
    choose(edit, "Learners", "");
    fireEvent.click(edit.getByRole("button", { name: "Save" }));
    expect(await card.findByText("Saved.", {}, T)).toBeVisible();
    expect(mockDb.reportDefinitions.at(-1)).toMatchObject({ groupBy: [], aggregates: [] });
    expect(card.queryByRole("table")).not.toBeInTheDocument();

    fireEvent.click(card.getByRole("button", { name: "Delete" }));
    fireEvent.click((await dialog("Delete this report?")).getByRole("button", { name: "Delete" }));
    await screen.findByRole("heading", { name: "Collections by fee head" }, T);
    await expect.poll(() => mockDb.reportDefinitions.length, T).toBe(before);
  });

  it("offers no change of a report that belongs to somebody else", async () => {
    const card = await cardOf(await start(), "Collections by fee head");
    expect(card.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(card.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  });
});
