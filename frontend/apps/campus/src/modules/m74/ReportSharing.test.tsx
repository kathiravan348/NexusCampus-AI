import { BI_REPORT, mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
const start = () =>
  renderApp("/reports", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
/** Makes the viewer the owner of the private demo report. */
const own = () => {
  const mine = mockDb.reportSchedules[0]!.recipientStaffProfileIds[1]!;
  mockDb.reportDefinitions = mockDb.reportDefinitions.map((row) =>
    row.id === BI_REPORT.rvAttendance ? { ...row, ownerStaffProfileId: mine } : row,
  );
};
const report = () => mockDb.reportDefinitions.find((row) => row.id === BI_REPORT.rvAttendance)!;

afterEach(() => {
  resetMockDb();
});

describe("Sharing and schedules (M74)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M74")?.load();
  }, 20_000);

  it("shares one's own report with a role and makes it private again", async () => {
    own();
    start();
    fireEvent.click(await screen.findByRole("button", { name: "Share" }, T));
    let box = await dialog("Share this report");
    const roles = await box.findAllByRole("checkbox", {}, T);
    fireEvent.click(roles[0]!);
    fireEvent.click(box.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Shared.", {}, T)).toBeVisible();
    expect(report()).toMatchObject({ visibility: "shared" });
    expect(report().sharedRoleIds).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    box = await dialog("Share this report");
    fireEvent.click(box.getByRole("checkbox", { checked: true }));
    fireEvent.click(box.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Only you can see this report now.", {}, T)).toBeVisible();
    expect(report().visibility).toBe("private");
  });

  it("makes, changes and deletes a schedule", async () => {
    own();
    start();
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Schedules" }, T));
    const before = mockDb.reportSchedules.length;
    fireEvent.click(await screen.findByRole("button", { name: "New schedule" }, T));
    const box = await dialog("New schedule");
    const save = box.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    const choose = (name: string, value: string) =>
      fireEvent.change(box.getByRole("combobox", { name }), { target: { value } });
    choose("Report", BI_REPORT.rvAttendance);
    // A private report is offered to its owner only.
    expect(box.getAllByRole("checkbox")).toHaveLength(1);
    choose("Report", BI_REPORT.rvFees);
    expect(box.getAllByRole("checkbox").length).toBeGreaterThan(1);
    choose("How often", "monthly");
    choose("Day of the month", "5");
    fireEvent.click(box.getAllByRole("checkbox")[0]!);
    fireEvent.click(save);
    expect(await screen.findByText("Saved.", {}, T)).toBeVisible();
    expect(mockDb.reportSchedules).toHaveLength(before + 1);
    expect(mockDb.reportSchedules.at(-1)).toMatchObject({ frequency: "monthly", dayOfMonth: 5 });

    const card = within(
      (await screen.findByText("Every month on day 5 at 09:00", {}, T)).closest("li")!,
    );
    fireEvent.click(card.getByRole("button", { name: "Edit" }));
    const edit = await dialog("Edit this schedule");
    expect(edit.queryByRole("combobox", { name: "Report" })).not.toBeInTheDocument();
    fireEvent.change(edit.getByRole("combobox", { name: "How often" }), {
      target: { value: "daily" },
    });
    fireEvent.click(edit.getByRole("button", { name: "Save" }));
    expect(await card.findByText("Saved.", {}, T)).toBeVisible();
    expect(mockDb.reportSchedules.at(-1)).toMatchObject({ frequency: "daily", dayOfMonth: null });

    fireEvent.click(card.getByRole("button", { name: "Delete" }));
    fireEvent.click(
      (await dialog("Delete this schedule?")).getByRole("button", { name: "Delete" }),
    );
    await expect.poll(() => mockDb.reportSchedules.length, T).toBe(before);
  });
});
