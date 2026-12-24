import { CAMPUS, mockDb, TENANT, USER, roleId } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

async function openUser(name: string) {
  renderApp("/access", { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });
  const table = await screen.findByRole("table", { name: "User accounts" });
  fireEvent.click(await within(table).findByRole("button", { name }));
  return screen.findByRole("dialog", { name });
}

describe("UserDetail", () => {
  it("lists assignments, adds a role and suspends the user", async () => {
    const dialog = await openUser("Arjun Mehta");
    expect(await within(dialog).findByText("Teacher", { selector: "p" })).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText("Role"), {
      target: { value: roleId(TENANT.littleSteps, "admin") },
    });
    fireEvent.change(within(dialog).getByLabelText("Applies to"), {
      target: { value: "institution" },
    });
    fireEvent.change(within(dialog).getByLabelText("Where"), { target: { value: "ins-ls" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add role" }));
    expect(await within(dialog).findByText("Administrator", { selector: "p" })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Suspend" }));
    expect(await within(dialog).findByRole("button", { name: "Reactivate" })).toBeInTheDocument();
    expect(within(dialog).getByText("Suspended")).toBeInTheDocument();
  });

  it("says why a campus administrator cannot give a role for the whole institution", async () => {
    for (const a of mockDb.roleAssignments.filter((r) => r.userId === USER.lsPriya)) {
      a.roleId = roleId(TENANT.littleSteps, "admin");
      a.scope = { kind: "campus", targetId: CAMPUS.littleSteps };
    }
    const dialog = await openUser("Arjun Mehta");
    await within(dialog).findByText("Teacher", { selector: "p" });
    fireEvent.change(within(dialog).getByLabelText("Role"), {
      target: { value: roleId(TENANT.littleSteps, "owner") },
    });
    fireEvent.change(within(dialog).getByLabelText("Applies to"), {
      target: { value: "institution" },
    });
    fireEvent.change(within(dialog).getByLabelText("Where"), { target: { value: "ins-ls" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add role" }));
    expect(
      await screen.findByText(/You can only give or change rights that you have yourself/),
    ).toBeInTheDocument();
  });

  it("finds a staff account without a staff profile and adds one", async () => {
    renderApp("/access", { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });
    fireEvent.click(await screen.findByRole("button", { name: "Invite user" }));
    const invite = await screen.findByRole("dialog", { name: "Invite user" });
    const choose = async (label: RegExp, value: string) => {
      const select = (await within(invite).findByLabelText(label)) as HTMLSelectElement;
      await waitFor(() => expect([...select.options].map((o) => o.value)).toContain(value));
      fireEvent.change(select, { target: { value } });
    };
    fireEvent.change(within(invite).getByLabelText(/Full name/), {
      target: { value: "Asha Nair" },
    });
    fireEvent.change(within(invite).getByLabelText(/Email/), {
      target: { value: "asha.nair@littlesteps.example.in" },
    });
    await choose(/Role/, roleId(TENANT.littleSteps, "teacher"));
    await choose(/Applies to/, "campus");
    await choose(/Where/, CAMPUS.littleSteps);
    fireEvent.click(within(invite).getByLabelText(/Works here as staff/));
    fireEvent.click(within(invite).getByRole("button", { name: "Send invitation" }));

    const table = await screen.findByRole("table", { name: "User accounts" });
    await within(table).findByText("Asha Nair");
    fireEvent.click(screen.getByLabelText("Only staff without a staff profile"));
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(2));
    fireEvent.click(within(table).getByRole("button", { name: "Asha Nair" }));
    const dialog = await screen.findByRole("dialog", { name: "Asha Nair" });
    expect(within(dialog).getByText(/cannot record anything yet/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Add staff profile" }));
    expect(await screen.findByText("Staff profile added.")).toBeInTheDocument();
    await waitFor(() => expect(within(table).queryByText("Asha Nair")).not.toBeInTheDocument());
    fireEvent.click(screen.getByLabelText("Only staff without a staff profile"));
    expect(await within(table).findByText("Asha Nair")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("protects your own account: no status change, last admin role cannot be removed", async () => {
    const dialog = await openUser("Priya Raman");
    expect(await within(dialog).findByText(/This is your account/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Suspend" })).not.toBeInTheDocument();

    fireEvent.click(await within(dialog).findByRole("button", { name: "Remove Owner" }));
    await screen.findByText("Role removed.");
    expect(within(dialog).getByRole("button", { name: "Remove Administrator" })).toBeDisabled();
  });
});
