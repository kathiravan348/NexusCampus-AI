import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
type Box = ReturnType<typeof within>;
const show = async (tab: string, list = tab, role: "admin" | "teacher" = "admin") => {
  renderApp("/sustainability", { as: persona(TENANT.riverside, role), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: tab }, T));
  return within(await screen.findByRole("list", { name: list }, T));
};
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
const press = (box: Box, name: string) => fireEvent.click(box.getByRole("button", { name }));
const fill = (box: Box, label: string, value: string) =>
  fireEvent.change(box.getByLabelText(label), { target: { value } });
const days = (box: Box, from: string, to: string) => {
  fill(box, "First day", from);
  fill(box, "Last day", to);
};
function giveTeacher(...codes: string[]) {
  const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
  role.permissions = [...role.permissions.filter((code) => !code.startsWith("m81.")), ...codes];
}

afterEach(() => {
  resetMockDb();
});

describe("Sustainability actions (M81)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M81")?.load();
  }, 20_000);

  it("enters travel only as a total of five people or more", async () => {
    const travel = await show("Usage", "Travel");
    fireEvent.click(screen.getByRole("button", { name: "Enter usage" }));
    const box = await dialog("Enter usage");
    fill(box, "Activity", "rail");
    fill(box, "Distance in km", "740");
    days(box, "2026-11-01", "2026-11-30");
    fill(box, "Number of people", "4");
    expect(box.getByRole("button", { name: "Enter usage" })).toBeDisabled();
    fill(box, "Number of people", "6");
    press(box, "Enter usage");
    expect(await travel.findByText("Train: 740 km", {}, T)).toBeVisible();
  });

  it("keeps the form when a period is entered twice, and removes only typed entries", async () => {
    const energy = await show("Usage", "Energy");
    expect(energy.getAllByRole("button", { name: "Remove" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Enter usage" }));
    const box = await dialog("Enter usage");
    fill(box, "Activity", "diesel");
    fill(box, "Amount in kWh", "50");
    days(box, "2026-10-01", "2026-10-31");
    press(box, "Enter usage");
    expect(await box.findByRole("alert", {}, T)).toBeVisible();
    press(box, "Cancel");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), T);
    press(energy, "Remove");
    press(await dialog("Remove this entry?"), "Remove");
    await waitFor(() => expect(energy.queryByText(/^Diesel/)).not.toBeInTheDocument(), T);
  });

  it("adds an own factor and removes it again", async () => {
    const factors = await show("Emission factors");
    fireEvent.click(screen.getByRole("button", { name: "Add your own factor" }));
    const box = await dialog("Add your own factor");
    fill(box, "Activity", "mains");
    fill(box, "kg CO₂e per litre", "0.0003");
    fill(box, "Source", "Water board");
    fill(box, "Valid from", "2026-11-01");
    press(box, "Add your own factor");
    expect(await factors.findByText("Source: Water board", {}, T)).toBeVisible();
    expect(factors.getAllByText("Your own")).toHaveLength(2);
    fireEvent.click(factors.getAllByRole("button", { name: "Remove" }).at(-1)!);
    press(await dialog("Remove this factor?"), "Remove");
    await waitFor(() => expect(factors.queryByText(/Water board/)).not.toBeInTheDocument(), T);
  });

  it("uses an AI text, changes it and approves the report", async () => {
    const reports = await show("Carbon reports");
    fireEvent.click(await reports.findByRole("button", { name: "Use this text" }, T));
    press(await dialog("Use this text in the report?"), "Use this text");
    await waitFor(() => expect(reports.getAllByText(/^अक्टूबर में/)).toHaveLength(2), T);
    expect(reports.getByText("Draft")).toBeVisible();
    press(reports, "Write the text");
    const box = await dialog("Write the text");
    fill(box, "Text", "Electricity was the largest part.");
    press(box, "Save");
    expect(await reports.findByText("Electricity was the largest part.", {}, T)).toBeVisible();
    press(reports, "Approve");
    press(await dialog("Approve this report?"), "Approve");
    await waitFor(() => expect(reports.getAllByText("Approved")).toHaveLength(2), T);
    expect(reports.queryByRole("button", { name: "Write the text" })).not.toBeInTheDocument();
  });

  it("deletes a draft and makes the report again; withdraws an approved one", async () => {
    const reports = await show("Carbon reports");
    press(reports, "Delete the draft");
    press(await dialog("Delete this draft?"), "Delete the draft");
    await waitFor(() => expect(reports.queryByText("Draft")).not.toBeInTheDocument(), T);
    fireEvent.click(await screen.findByRole("button", { name: "Make a report" }, T));
    const box = await dialog("Make a report");
    days(box, "2026-10-01", "2026-10-31");
    press(box, "Make a report");
    expect(await reports.findByText("All institutions", {}, T)).toBeVisible();
    press(reports, "Withdraw");
    press(await dialog("Withdraw this report?"), "Withdraw");
    expect(await reports.findByText("Withdrawn", {}, T)).toBeVisible();
  });

  it("gives an approver only the approving buttons", async () => {
    giveTeacher("m81.reports.approve");
    const reports = await show("Carbon reports", "Carbon reports", "teacher");
    expect(reports.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Approve",
      "Withdraw",
    ]);
    expect(screen.queryByRole("button", { name: "Make a report" })).not.toBeInTheDocument();
  });

  it("gives a reader no buttons", async () => {
    giveTeacher("m81.sustainability.read");
    const reports = await show("Carbon reports", "Carbon reports", "teacher");
    expect(reports.queryByRole("button")).not.toBeInTheDocument();
  });
});
