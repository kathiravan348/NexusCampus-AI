import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const start = async (tab: string, as: "admin" | "teacher" = "admin") => {
  renderApp("/marketplace", { as: persona(TENANT.riverside, as), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: tab }, T));
  return within(await screen.findByRole("list", { name: tab }, T));
};
const card = async (list: Awaited<ReturnType<typeof start>>, name: string) =>
  within((await list.findByRole("heading", { name }, T)).closest("li")!);
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
const press = (box: ReturnType<typeof within>, name: string) =>
  fireEvent.click(box.getByRole("button", { name }));
function giveTeacher(...codes: string[]) {
  const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
  role.permissions = [...role.permissions.filter((code) => !/^m(76|01)\./.test(code)), ...codes];
}

afterEach(() => {
  resetMockDb();
});

describe("Marketplace actions (M76)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M76")?.load();
  }, 20_000);

  it("asks for an extension that is not here yet", async () => {
    const list = await start("Browse");
    const theme = await card(list, "Demo Calm Theme");
    fireEvent.click(await theme.findByRole("button", { name: "Ask to add" }, T));
    press(await dialog("Ask to add Demo Calm Theme 1.0.0?"), "Ask to add");
    expect(
      await theme.findByText("Asked. Someone who may approve has to allow it.", {}, T),
    ).toBeVisible();
    expect(theme.queryByRole("button")).not.toBeInTheDocument();
    const widgets = await card(list, "Demo Timetable Widgets");
    expect(widgets.queryByRole("button", { name: "Ask to add" })).not.toBeInTheDocument();
  });

  it("approves with the ticked rights only, installs, and removes", async () => {
    const labels = await card(await start("Added here"), "Demo Library Labels 1.0.0");
    press(labels, "Approve");
    const box = await dialog("Approve Demo Library Labels?");
    const right = box.getByRole("checkbox", { name: "m01.institution.read" });
    expect(right).not.toBeChecked();
    fireEvent.click(right);
    press(box, "Approve");
    fireEvent.click(await labels.findByRole("button", { name: "Install" }, T));
    press(await dialog("Install Demo Library Labels?"), "Install");
    fireEvent.click(await labels.findByRole("button", { name: "Remove" }, T));
    const row = mockDb.extensionInstalls.find((item) => item.extensionId === "mex-library")!;
    expect(row.grantedPermissions).toEqual(["m01.institution.read"]);
    press(await dialog("Remove Demo Library Labels?"), "Remove");
    expect(await labels.findByText("Removed", {}, T)).toBeVisible();
    expect(labels.queryByRole("button")).not.toBeInTheDocument();
  });

  it("turns a request down with a reason", async () => {
    const labels = await card(await start("Added here"), "Demo Library Labels 1.0.0");
    press(labels, "Turn down");
    const box = await dialog("Turn down Demo Library Labels?");
    expect(box.getByRole("button", { name: "Turn down" })).toBeDisabled();
    fireEvent.change(box.getByLabelText("Reason"), { target: { value: "Not needed" } });
    press(box, "Turn down");
    expect(await labels.findByText("Not needed", {}, T)).toBeVisible();
  });

  it("lets an approver give only rights they hold, and not install", async () => {
    giveTeacher("m76.extensions.approve");
    const list = await start("Added here", "teacher");
    const widgets = await card(list, "Demo Timetable Widgets 1.0.0");
    expect(widgets.queryByRole("button")).not.toBeInTheDocument();
    press(await card(list, "Demo Library Labels 1.0.0"), "Approve");
    const box = await dialog("Approve Demo Library Labels?");
    expect(box.getByRole("checkbox", { name: "m01.institution.read" })).toBeDisabled();
    expect(box.getByText("You do not have this right, so you cannot give it.")).toBeVisible();
  });

  it("offers a reader no way to ask", async () => {
    giveTeacher("m76.marketplace.read");
    const list = await start("Browse", "teacher");
    expect(list.queryByRole("button", { name: "Ask to add" })).not.toBeInTheDocument();
  });
});
