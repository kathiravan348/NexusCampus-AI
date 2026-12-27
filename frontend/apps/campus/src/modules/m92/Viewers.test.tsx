import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

async function open() {
  renderApp("/cameras", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Who may watch" }));
  return within(await screen.findByRole("tabpanel", { name: "Who may watch" }));
}
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name, hidden: false }));
const dialog = async () => within(await screen.findByRole("dialog"));
const fill = (box: ReturnType<typeof within>, label: RegExp, value: string) =>
  fireEvent.change(box.getByLabelText(label), { target: { value } });

async function choose(cameraName: string) {
  press("Choose a person");
  const box = await dialog();
  fill(box, /^Campus/, "cmp-rv-south");
  fill(box, /^Person/, "rp-rv-amira-staff");
  fireEvent.click(box.getByRole("checkbox", { name: cameraName }));
  fill(box, /^From this time/, "08:00");
  fill(box, /^Until this time/, "15:00");
  fill(box, /^First day/, "2026-12-14");
  fill(box, /^Last day/, "2027-06-30");
  fireEvent.click(box.getByRole("button", { name: "Choose a person" }));
  expect(await screen.findByText("The person was chosen.")).toBeVisible();
}

describe("Who may watch", () => {
  it("shows the chosen people with their cameras, days and hours", async () => {
    const panel = await open();
    const list = within(await panel.findByRole("list", { name: "Who may watch" }));
    expect(list.getByRole("heading", { name: "Thomas Walsh" })).toBeVisible();
    expect(list.getByText("Ground floor corridor, Main gate")).toBeVisible();
    expect(list.getByText("07:30–16:00")).toBeVisible();
    expect(panel.getByText("Locked")).toBeVisible();
    expect(panel.getByText("Ended choices")).toBeVisible();
  });

  it("keeps classrooms locked until the rules are confirmed, and locks them again", async () => {
    const panel = await open();
    await panel.findByText("Locked");
    press("Choose a person");
    let box = await dialog();
    fill(box, /^Campus/, "cmp-rv-south");
    fill(box, /^Person/, "rp-rv-amira-staff");
    expect(box.queryByRole("checkbox", { name: "Year 5 room" })).not.toBeInTheDocument();
    expect(box.getByText(/^Nobody can watch a classroom until/)).toBeVisible();
    fireEvent.click(box.getByRole("button", { name: "Cancel" }));

    press("Confirm the local rules");
    box = await dialog();
    const save = box.getByRole("button", { name: "Confirm the local rules" });
    fill(box, /^What was checked/, "Checked with our lawyer");
    fireEvent.click(box.getAllByRole("checkbox")[0]!);
    expect(save).toBeDisabled();
    fireEvent.click(box.getAllByRole("checkbox")[1]!);
    fireEvent.click(save);
    expect(await panel.findByText("Checked with our lawyer")).toBeVisible();

    await choose("Year 5 room");
    const list = within(panel.getByRole("list", { name: "Who may watch" }));
    expect(await list.findByRole("heading", { name: "Amira Shah" })).toBeVisible();

    press("Lock classrooms");
    fireEvent.click((await dialog()).getByRole("button", { name: "Lock classrooms" }));
    expect(await panel.findByText("Locked")).toBeVisible();
    expect(mockDb.cameraViewers.filter((row) => row.endedAt === null)).toHaveLength(1);
  });

  it("offers a bus driver no classroom", async () => {
    mockDb.cameraClassroomRules.push({
      ...mockDb.cameraClassroomRules[0]!,
      id: "ccr-rv",
      tenantId: TENANT.riverside,
      institutionId: "ins-rv",
      confirmedByStaffProfileId: "rp-rv-helen-staff",
    });
    const panel = await open();
    await panel.findByText("Allowed");
    press("Choose a person");
    const box = await dialog();
    fill(box, /^Campus/, "cmp-rv-north");
    fill(box, /^Person/, "rp-rv-tom-staff");
    expect(box.getByRole("checkbox", { name: "Main gate" })).toBeVisible();
    expect(box.queryByRole("checkbox", { name: "Room 101" })).not.toBeInTheDocument();
    expect(box.getByText(/^Classroom cameras are for teachers/)).toBeVisible();
  });

  it("ends access at once", async () => {
    const panel = await open();
    await panel.findByRole("heading", { name: "Thomas Walsh" });
    press("End access");
    fireEvent.click((await dialog()).getByRole("button", { name: "End access" }));
    expect(await panel.findByText("Nobody may watch")).toBeVisible();
  });
});
