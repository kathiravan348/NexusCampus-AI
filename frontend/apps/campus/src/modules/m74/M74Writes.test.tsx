import { BI_NL_DRAFT, BI_SCHEDULE, mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const open = async (tab: string) => {
  renderApp("/reports", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: tab }, T));
  return within(await screen.findByRole("list", { name: tab }, T));
};
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
const draft = () => mockDb.nlReportDrafts.find((row) => row.id === BI_NL_DRAFT.pending)!;

afterEach(() => {
  resetMockDb();
});

describe("Report actions (M74)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M74")?.load();
  }, 20_000);

  it("saves an AI draft as a private report under a name a person chose", async () => {
    const list = await open("AI drafts");
    const runs = mockDb.reportRuns.length;
    fireEvent.click(list.getByRole("button", { name: "Save as report" }));
    const box = await dialog("Save this draft as a report?");
    const field = box.getByRole("textbox", { name: "Name of the report" });
    expect(field).toHaveValue("Show daily attendance totals for December.");
    fireEvent.change(field, { target: { value: "  " } });
    expect(box.getByRole("button", { name: "Save as report" })).toBeDisabled();
    fireEvent.change(field, { target: { value: "December attendance" } });
    fireEvent.click(box.getByRole("button", { name: "Save as report" }));
    expect(await screen.findByText("Saved. You find it under Reports.", {}, T)).toBeVisible();
    expect(mockDb.reportDefinitions.at(-1)).toMatchObject({
      name: "December attendance",
      visibility: "private",
      ownerStaffProfileId: draft().decidedByStaffProfileId,
    });
    expect(mockDb.reportRuns).toHaveLength(runs);
    expect(screen.queryByRole("button", { name: "Save as report" })).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Reports" }));
    expect(await screen.findByRole("heading", { name: "December attendance" }, T)).toBeVisible();
  });

  it("turns an AI draft down without making a report", async () => {
    const list = await open("AI drafts");
    const reports = mockDb.reportDefinitions.length;
    fireEvent.click(list.getByRole("button", { name: "Dismiss" }));
    fireEvent.click((await dialog("Dismiss this draft?")).getByRole("button", { name: "Dismiss" }));
    expect(await screen.findByText("Dismissed.", {}, T)).toBeVisible();
    expect(draft().decision).toBe("rejected");
    expect(mockDb.reportDefinitions).toHaveLength(reports);
  });

  it("pauses a schedule and starts it again", async () => {
    const list = await open("Schedules");
    fireEvent.click(list.getByRole("button", { name: "Pause" }));
    fireEvent.click((await dialog("Pause this schedule?")).getByRole("button", { name: "Pause" }));
    expect(await list.findByRole("button", { name: "Resume" }, T)).toBeVisible();
    expect(mockDb.reportSchedules.find((row) => row.id === BI_SCHEDULE.rvWeekly)).toMatchObject({
      active: false,
      nextRunAt: null,
    });
    fireEvent.click(list.getByRole("button", { name: "Resume" }));
    fireEvent.click(
      (await dialog("Resume this schedule?")).getByRole("button", { name: "Resume" }),
    );
    expect(await list.findByRole("button", { name: "Pause" }, T)).toBeVisible();
  });
});
