import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const settingCard = async (name: string) => {
  renderApp("/operations/group", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Group settings" }, T));
  const rows = await screen.findByRole("list", { name: "Group settings" }, T);
  return within(within(rows).getByRole("heading", { name }).closest("li")!);
};
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
const setting = (key: string) => mockDb.groupSettings.find((row) => row.key === key)!;

afterEach(() => {
  resetMockDb();
});

describe("Group settings actions (M73)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M73")?.load();
  }, 20_000);

  it("changes a value and unlocks it, but never sends a number out of range", async () => {
    const name = "Minutes before a learner is late";
    const card = await settingCard(name);
    expect(card.queryByRole("button", { name: "Set for one institution" })).not.toBeInTheDocument();
    fireEvent.click(card.getByRole("button", { name: "Change" }));
    const box = await dialog("Change the group's value");
    const field = box.getByRole("textbox", { name: "New value" });
    expect(field).toHaveValue("10");
    fireEvent.change(field, { target: { value: "500" } });
    expect(box.getByText("Enter a whole number from 0 to 120.")).toBeVisible();
    expect(box.getByRole("button", { name: "Change" })).toBeDisabled();
    fireEvent.change(field, { target: { value: "15" } });
    fireEvent.change(box.getByRole("combobox"), { target: { value: "default" } });
    fireEvent.click(box.getByRole("button", { name: "Change" }));
    expect(await card.findByText("Saved.", {}, T)).toBeVisible();
    expect(setting("attendance.late_after_minutes")).toMatchObject({ value: 15, lock: "default" });
    expect(await card.findByRole("button", { name: "Set for one institution" }, T)).toBeVisible();
  });

  it("asks to remove an own value before locking, then lets the group's value count again", async () => {
    const card = await settingCard("Days between fee reminders");
    fireEvent.click(card.getByRole("button", { name: "Change" }));
    const box = await dialog("Change the group's value");
    expect(box.getByText(/^To lock this value, first remove/)).toBeVisible();
    expect(box.queryByRole("combobox")).not.toBeInTheDocument();
    fireEvent.click(box.getByRole("button", { name: "Cancel" }));
    const label = "Remove the own value: Riverside School";
    fireEvent.click(await card.findByRole("button", { name: label }, T));
    fireEvent.click((await dialog("Remove the own value?")).getByRole("button", { name: label }));
    expect(await card.findByText("Removed. The group's value counts again.", {}, T)).toBeVisible();
    expect(mockDb.settingOverrides).toHaveLength(0);
  });

  it("gives one institution its own value", async () => {
    const card = await settingCard("Main language");
    fireEvent.click(card.getByRole("button", { name: "Set for one institution" }));
    const box = await dialog("A value for one institution");
    fireEvent.change(box.getByRole("combobox", { name: "New value" }), {
      target: { value: "hi-IN" },
    });
    fireEvent.click(box.getByRole("button", { name: "Set for one institution" }));
    expect(await card.findByText("Saved.", {}, T)).toBeVisible();
    expect(await card.findByText(/Riverside School.*Hindi/, {}, T)).toBeVisible();
  });

  it("shows no action to someone who may only read", async () => {
    mockDb.roles = mockDb.roles.map((role) => ({
      ...role,
      permissions: role.permissions.filter((code) => code !== "m73.settings.manage"),
    }));
    const card = await settingCard("Main language");
    expect(card.queryByRole("button")).not.toBeInTheDocument();
  });
});
