import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const start = async (tab: string, as: "admin" | "teacher" = "admin") => {
  renderApp("/integrations", { as: persona(TENANT.riverside, as), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: tab }, T));
  return within(await screen.findByRole("list", { name: tab }, T));
};
const confirm = async (title: string, name: string) =>
  fireEvent.click(
    within(await screen.findByRole("dialog", { name: title }, T)).getByRole("button", { name }),
  );

afterEach(() => {
  resetMockDb();
});

describe("Services and suggested matches (M75)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M75")?.load();
  }, 20_000);

  it("adds an unfinished service, and disconnects one before it can be removed", async () => {
    const list = await start("Connections");
    const card = async (name: string) =>
      within((await list.findByRole("heading", { name }, T)).closest("li")!);
    fireEvent.click(screen.getByRole("button", { name: "Add a service" }));
    const box = within(await screen.findByRole("dialog", { name: "Add a service" }, T));
    expect(box.getByRole("button", { name: "Add a service" })).toBeDisabled();
    fireEvent.change(box.getByLabelText("Kind of service"), {
      target: { value: "payment_gateway" },
    });
    fireEvent.change(box.getByLabelText("Name"), { target: { value: "Fees online" } });
    fireEvent.click(box.getByRole("button", { name: "Add a service" }));
    expect((await card("Fees online")).getByText("Payments")).toBeVisible();

    const roster = await card("Demo SIS");
    expect(roster.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
    fireEvent.click(roster.getByRole("button", { name: "Disconnect" }));
    await confirm("Disconnect Demo SIS?", "Disconnect");
    fireEvent.click(await roster.findByRole("button", { name: "Remove" }, T));
    await confirm("Remove Demo SIS?", "Remove");
    await waitFor(
      () => expect(list.queryByRole("heading", { name: "Demo SIS" })).not.toBeInTheDocument(),
      T,
    );
  });

  it.each([
    ["Accept", "Accept this match?", "accepted"],
    ["Dismiss", "Dismiss this match?", "dismissed"],
  ])("lets a person decide once: %s", async (label, title, decision) => {
    const before = structuredClone(mockDb.mappingSets);
    const list = await start("Suggested matches");
    const row = mockDb.mappingSuggestions.find((x) => x.decision === "pending")!;
    fireEvent.click(list.getByRole("button", { name: label }));
    await confirm(title, label);
    expect(await list.findByText("Saved.", {}, T)).toBeVisible();
    expect(mockDb.mappingSuggestions.find((x) => x.id === row.id)?.decision).toBe(decision);
    await waitFor(() => expect(list.queryByRole("button")).not.toBeInTheDocument(), T);
    expect(mockDb.mappingSets).toEqual(before);
  });

  it("gives a reader no buttons", async () => {
    const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
    role.permissions = [...role.permissions, "m75.integrations.read"];
    const list = await start("Connections", "teacher");
    expect(list.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add a service" })).not.toBeInTheDocument();
  });
});
