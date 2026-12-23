import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
type Box = ReturnType<typeof within>;
const show = async (tab: string, tenant: string = TENANT.riverside, role = "admin") => {
  renderApp("/edge-nodes", { as: persona(tenant, role), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: tab }, T));
  return within(await screen.findByRole("list", { name: tab }, T));
};
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
const press = (box: Box, name: string) => fireEvent.click(box.getByRole("button", { name }));
const cardOf = async (list: Box, name: string) =>
  within((await list.findByRole("heading", { name }, T)).closest("li")!);
/** Little Steps has a request that waits; its code still works. */
const renewRequest = () => {
  const row = mockDb.edgeEnrolments.find(({ codeHint }) => codeHint === "L8PD")!;
  const now = Date.now();
  row.createdAt = new Date(now - 3_600_000).toISOString();
  row.expiresAt = new Date(now + 3_600_000).toISOString();
  row.requestedByStaffProfileId = "profile-of-someone-else";
};
const teacherHas = (...codes: string[]) => {
  const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
  role.permissions = [...role.permissions.filter((code) => !code.startsWith("m79.")), ...codes];
};

afterEach(() => {
  resetMockDb();
});

describe("Edge node actions (M79)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M79")?.load();
  }, 20_000);

  it("adds a server and shows its code once", async () => {
    const nodes = await show("Campus servers");
    fireEvent.click(screen.getByRole("button", { name: "Add a campus server" }));
    const box = await dialog("Add a campus server");
    expect(box.getByRole("button", { name: "Add a campus server" })).toBeDisabled();
    fireEvent.change(box.getByLabelText("Name"), { target: { value: "Hostel node" } });
    fireEvent.change(box.getByLabelText("Where it stands"), { target: { value: "Hostel" } });
    press(box, "Add a campus server");
    const shown = await dialog("Type this code on the server");
    const code = (shown.getByLabelText("Joining code") as HTMLInputElement).value;
    expect(code).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/);
    press(shown, "I have typed it");
    await waitFor(() => expect(screen.queryByDisplayValue(code)).not.toBeInTheDocument(), T);
    const card = await cardOf(nodes, "Hostel node");
    expect(card.getByRole("button", { name: "New code" })).toBeVisible();
    expect(card.queryByRole("button", { name: "Retire" })).not.toBeInTheDocument();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(code);
  });

  it("renames a server, and retires one with waiting changes only when they may be lost", async () => {
    const nodes = await show("Campus servers");
    press(await cardOf(nodes, "South campus node"), "Edit");
    const edit = await dialog("Edit South campus node");
    fireEvent.change(edit.getByLabelText("Name"), { target: { value: "Gate node" } });
    press(edit, "Save");
    const card = await cardOf(nodes, "Gate node");
    press(card, "Retire");
    press(await dialog("Retire Gate node?"), "Retire");
    expect(await card.findByRole("alert", {}, T)).toBeVisible();
    press(card, "Retire");
    const again = await dialog("Retire Gate node?");
    fireEvent.click(again.getByRole("checkbox", { name: /may be lost/ }));
    press(again, "Retire");
    expect(await card.findByText("No longer used", {}, T)).toBeVisible();
    expect(card.queryByRole("button")).not.toBeInTheDocument();
  });

  it("lets a waiting server in", async () => {
    renewRequest();
    const requests = await show("Joining requests", TENANT.littleSteps);
    press(requests, "Let in");
    const box = await dialog("Let Centre node in?");
    expect(box.getByText(/ends in L8PD/)).toBeVisible();
    press(box, "Let in");
    expect(await requests.findByText("Approved", {}, T)).toBeVisible();
    expect(requests.queryByRole("button")).not.toBeInTheDocument();
  });

  it("turns a server down with a reason", async () => {
    renewRequest();
    const requests = await show("Joining requests", TENANT.littleSteps);
    press(requests, "Turn down");
    const box = await dialog("Turn Centre node down?");
    expect(box.getByRole("button", { name: "Turn down" })).toBeDisabled();
    fireEvent.change(box.getByLabelText("Reason"), { target: { value: "Nobody knows it." } });
    press(box, "Turn down");
    expect(await requests.findByText("Nobody knows it.", {}, T)).toBeVisible();
  });

  it("settles a conflict; a safety record offers the central one only", async () => {
    const conflicts = await show("Sync conflicts");
    expect(conflicts.getAllByRole("button", { name: "Keep the central record" })).toHaveLength(2);
    press(conflicts, "Use the campus server's change");
    press(await dialog("Use the campus server's change?"), "Use the campus server's change");
    expect(await conflicts.findByText("The campus server's change was kept.", {}, T)).toBeVisible();
    expect(conflicts.getAllByText("Needs a decision")).toHaveLength(1);
  });

  it("shows a reader no buttons", async () => {
    teacherHas("m79.edge.read");
    const nodes = await show("Campus servers", TENANT.riverside, "teacher");
    expect(nodes.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add a campus server" })).not.toBeInTheDocument();
  });
});
