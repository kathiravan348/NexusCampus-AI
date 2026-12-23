import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
type Box = ReturnType<typeof within>;
const show = async (tab: string, role: "admin" | "teacher" = "admin") => {
  renderApp("/smart-campus", { as: persona(TENANT.riverside, role), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: tab }, T));
  return within(await screen.findByRole("list", { name: tab }, T));
};
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
const press = (box: Box, name: string) => fireEvent.click(box.getByRole("button", { name }));
const fill = (box: Box, label: string, value: string) =>
  fireEvent.change(box.getByLabelText(label), { target: { value } });
const cardOf = async (list: Box, name: string) =>
  within((await list.findByRole("heading", { name }, T)).closest("li")!);
function giveTeacher(...codes: string[]) {
  const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
  role.permissions = [...role.permissions.filter((code) => !code.startsWith("m80.")), ...codes];
}

afterEach(() => {
  resetMockDb();
});

describe("Smart campus actions (M80)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M80")?.load();
  }, 20_000);

  it("adds a door reader through a campus server and starts it", async () => {
    const devices = await show("Devices");
    fireEvent.click(screen.getByRole("button", { name: "Add a device" }));
    const box = await dialog("Add a device");
    fill(box, "Name", "Library door reader");
    fill(box, "Kind", "access_reader");
    fill(box, "Serial number", "demo-reader-1");
    expect(box.getByRole("button", { name: "Add a device" })).toBeDisabled();
    await box.findByLabelText("Campus server", {}, T);
    fill(box, "Campus server", mockDb.edgeNodes.find((n) => n.name === "North campus node")!.id);
    press(box, "Add a device");
    expect(await box.findByRole("alert", {}, T)).toBeVisible();
    fill(box, "Serial number", "demo-reader-9");
    press(box, "Add a device");
    const card = await cardOf(devices, "Library door reader");
    expect(card.queryByRole("button", { name: "Retire" })).not.toBeInTheDocument();
    press(card, "Start");
    press(await dialog("Start Library door reader?"), "Start");
    expect(await card.findByText("Working", {}, T)).toBeVisible();
    expect(await card.findByText(/^Certificate valid until/, {}, T)).toBeVisible();
  });

  it("asks what a meter measures, and removes a device that never started", async () => {
    const devices = await show("Devices");
    fireEvent.click(screen.getByRole("button", { name: "Add a device" }));
    const box = await dialog("Add a device");
    fill(box, "Name", "Roof meter");
    fill(box, "Kind", "energy_meter");
    fill(box, "What it measures", "solar");
    fill(box, "Serial number", "demo-meter-9");
    press(box, "Add a device");
    press(await cardOf(devices, "Roof meter"), "Remove");
    press(await dialog("Remove Roof meter?"), "Remove");
    await waitFor(() => expect(devices.queryByText("Roof meter")).not.toBeInTheDocument(), T);
  });

  it("cuts a device off and gives it a new certificate", async () => {
    const card = await cardOf(await show("Devices"), "North gate reader");
    fireEvent.click(await card.findByRole("button", { name: "Withdraw certificate" }, T));
    const name = "Withdraw the certificate of North gate reader?";
    press(await dialog(name), "Withdraw certificate");
    expect(await card.findByText(/^Certificate withdrawn/, {}, T)).toBeVisible();
    press(card, "New certificate");
    press(await dialog("Give North gate reader a new certificate?"), "New certificate");
    expect(await card.findByText(/^Certificate valid until/, {}, T)).toBeVisible();
  });

  it("renames and retires a device", async () => {
    const devices = await show("Devices");
    press(await cardOf(devices, "Main water meter"), "Edit name");
    const box = await dialog("Edit the name of Main water meter");
    fill(box, "Name", "Tank meter");
    press(box, "Save");
    const card = await cardOf(devices, "Tank meter");
    press(card, "Retire");
    press(await dialog("Retire Tank meter?"), "Retire");
    expect(await card.findByText("No longer used", {}, T)).toBeVisible();
    expect(card.queryByRole("button")).not.toBeInTheDocument();
  });

  it("takes one answer to an energy idea", async () => {
    const ideas = await show("Energy ideas");
    press(ideas, "Accept");
    const box = await dialog("Accept this idea?");
    expect(box.getByText(/No device changes by itself/)).toBeVisible();
    press(box, "Accept");
    await waitFor(() => expect(ideas.getAllByText("Accepted")).toHaveLength(2), T);
    expect(ideas.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows no device buttons without the manage right", async () => {
    giveTeacher("m80.devices.read", "m80.energy.decide");
    const devices = await show("Devices", "teacher");
    expect(devices.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add a device" })).not.toBeInTheDocument();
  });
});
