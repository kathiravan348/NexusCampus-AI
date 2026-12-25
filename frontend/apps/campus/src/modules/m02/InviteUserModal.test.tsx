import { CAMPUS, TENANT, PERSON, mockDb, roleId } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

async function openInvite() {
  renderApp("/access", { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });
  fireEvent.click(await screen.findByRole("button", { name: "Invite user" }));
  return screen.findByRole("dialog", { name: "Invite user" });
}

/** Picks an option once it has loaded (role and campus options come from queries; slow under full-suite load). */
async function choose(dialog: HTMLElement, label: RegExp, value: string) {
  const select = (await within(dialog).findByLabelText(label)) as HTMLSelectElement;
  await waitFor(() => expect([...select.options].map((o) => o.value)).toContain(value));
  fireEvent.change(select, { target: { value } });
}

describe("InviteUserModal", () => {
  it("invites a user who then appears in the list as invited", async () => {
    const dialog = await openInvite();
    fireEvent.change(within(dialog).getByLabelText(/Full name/), {
      target: { value: "Neha Kapoor" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Email/), {
      target: { value: "neha.kapoor@littlesteps.example.in" },
    });
    await choose(dialog, /Role/, roleId(TENANT.littleSteps, "teacher"));
    await choose(dialog, /Applies to/, "campus");
    await choose(dialog, /Where/, CAMPUS.littleSteps);
    // On by default for a staff role, at the place the role is given.
    expect(within(dialog).getByLabelText(/Works here as staff/)).toBeChecked();
    expect(within(dialog).getByLabelText(/Works at/)).toHaveValue("ins-ls");
    expect(within(dialog).getByLabelText("Campus")).toHaveValue(CAMPUS.littleSteps);
    fireEvent.click(within(dialog).getByRole("button", { name: "Send invitation" }));

    const table = await screen.findByRole("table", { name: "User accounts" });
    const row = (await within(table).findByText("Neha Kapoor")).closest("tr")!;
    expect(within(row).getByText("Invited")).toBeInTheDocument();
    fireEvent.click(within(table).getByRole("button", { name: "Neha Kapoor" }));
    const detail = await screen.findByRole("dialog", { name: "Neha Kapoor" });
    await within(detail).findByText("Teacher", { selector: "p" });
    expect(within(detail).queryByText("Staff profile")).not.toBeInTheDocument();
  });

  it("says when the account was made but its e-mail was not sent", async () => {
    server.use(
      http.post("*/api/v1/users/invite", () => {
        const user = mockDb.users.find((row) => row.tenantId === TENANT.littleSteps)!;
        return HttpResponse.json({ ...user, invitationSent: false }, { status: 201 });
      }),
    );
    const dialog = await openInvite();
    fireEvent.change(within(dialog).getByLabelText(/Full name/), { target: { value: "No Mail" } });
    fireEvent.change(within(dialog).getByLabelText(/Email/), {
      target: { value: "no.mail@littlesteps.example.in" },
    });
    await choose(dialog, /Role/, roleId(TENANT.littleSteps, "teacher"));
    await choose(dialog, /Applies to/, "campus");
    await choose(dialog, /Where/, CAMPUS.littleSteps);
    fireEvent.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    expect(await screen.findByText("Person added, but the e-mail was not sent")).toBeVisible();
    expect(screen.queryByText("Invitation sent.")).toBeNull();
  });

  it("needs a start date for staff and hides the staff fields for a guardian", async () => {
    const dialog = await openInvite();
    await choose(dialog, /Role/, roleId(TENANT.littleSteps, "teacher"));
    fireEvent.change(within(dialog).getByLabelText(/Works here from/), { target: { value: "" } });
    fireEvent.change(within(dialog).getByLabelText(/Full name/), { target: { value: "No Date" } });
    fireEvent.change(within(dialog).getByLabelText(/Email/), {
      target: { value: "no.date@littlesteps.example.in" },
    });
    await choose(dialog, /Applies to/, "campus");
    await choose(dialog, /Where/, CAMPUS.littleSteps);
    fireEvent.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    expect(await within(dialog).findByText("This field is required")).toBeInTheDocument();

    await choose(dialog, /Role/, roleId(TENANT.littleSteps, "guardian"));
    expect(within(dialog).queryByLabelText(/Works here/)).not.toBeInTheDocument();
  });

  it("invites the selected learner without creating another person", async () => {
    const learner = mockDb.people.find((p) => p.id === PERSON.lsRohan)!;
    learner.email = "rohan795@example.edu";
    const before = mockDb.people.length;
    const dialog = await openInvite();
    await choose(dialog, /Role/, roleId(TENANT.littleSteps, "learner"));
    await choose(dialog, /Person on record/, learner.id);
    await choose(dialog, /Applies to/, "own");
    expect(within(dialog).getByLabelText(/Email/)).toHaveValue(learner.email);
    fireEvent.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    await waitFor(() =>
      expect(mockDb.users.some((u) => u.personId === learner.id && u.status === "invited")).toBe(
        true,
      ),
    );
    expect(mockDb.people).toHaveLength(before);
  });
  it("validates required fields and a duplicate email", async () => {
    const dialog = await openInvite();
    fireEvent.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    expect((await within(dialog).findAllByText("This field is required")).length).toBeGreaterThan(
      0,
    );

    fireEvent.change(within(dialog).getByLabelText(/Full name/), { target: { value: "Again" } });
    fireEvent.change(within(dialog).getByLabelText(/Email/), {
      target: { value: "priya.raman@littlesteps.example.edu" },
    });
    await choose(dialog, /Role/, roleId(TENANT.littleSteps, "guardian"));
    await choose(dialog, /Person on record/, PERSON.lsSunita);
    await choose(dialog, /Applies to/, "own");
    fireEvent.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    expect(
      await within(dialog).findByText("This email already has an account."),
    ).toBeInTheDocument();
  });
});
