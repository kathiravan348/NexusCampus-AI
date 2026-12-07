import { mockDb, STAFF_EMPLOYMENT, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/people/hr";

function seedRiversideOnboardingTask() {
  mockDb.onboardingTasks.push({
    id: "0194f000-0000-7000-8000-000000004799",
    tenantId: TENANT.riverside,
    staffEmploymentId: STAFF_EMPLOYMENT.rvTom,
    title: "Complete Riverside safeguarding check",
    kind: "document",
    ownerStaffProfileId: null,
    dueOn: "2026-09-15",
    doneAt: null,
    doneByStaffProfileId: null,
    createdAt: "2026-09-01T08:00:00Z",
  });
}

function stripRiversidePermission(permission: string) {
  for (let i = 0; i < mockDb.roles.length; i += 1) {
    const role = mockDb.roles[i]!;
    if (role.tenantId === TENANT.riverside) {
      mockDb.roles[i] = {
        ...role,
        permissions: role.permissions.filter((p) => p !== permission),
      };
    }
  }
}

async function findNotice(text: string) {
  const el = await screen.findByText(text);
  expect(el).toHaveAttribute("role", "status");
  expect(el.closest('[aria-live="polite"]')).not.toBeNull();
  return el;
}

describe("M47 staff write controls", () => {
  it("marks an open onboarding task done for Riverside admin", async () => {
    seedRiversideOnboardingTask();
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });

    const staffList = await screen.findByRole("list", { name: "Staff employment records" });
    const tomRow = within(staffList)
      .getByText(/Employee RV-002/)
      .closest("li")!;
    fireEvent.click(within(tomRow).getByRole("button", { name: "Onboarding tasks" }));

    const tasks = await within(tomRow).findByRole("list", { name: "Onboarding tasks" });
    expect(within(tasks).getByText("Pending")).toBeInTheDocument();
    fireEvent.click(within(tasks).getByRole("button", { name: "Mark done" }));

    const notice = await findNotice("Onboarding task marked done.");
    expect(notice.textContent).not.toContain("Helen");
    expect(await within(tasks).findByText("Done")).toBeInTheDocument();
    expect(await within(tasks).findByText(/^Completed by Helen Carter on /)).toBeInTheDocument();
    expect(within(tasks).queryByRole("button", { name: "Mark done" })).not.toBeInTheDocument();
  });

  it("freezes, reopens and closes a position with focus return on cancel", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });

    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Positions" }));
    const posList = await screen.findByRole("list", { name: "Approved positions" });

    // Closed position shows no controls
    const headRow = within(posList).getByText("Head of School").closest("li")!;
    expect(within(headRow).queryByRole("button", { name: "Freeze" })).not.toBeInTheDocument();
    expect(within(headRow).queryByRole("button", { name: "Reopen" })).not.toBeInTheDocument();
    expect(within(headRow).queryByRole("button", { name: "Close" })).not.toBeInTheDocument();

    // Freeze open position
    const teacherRow = within(posList).getByText("Subject Teacher").closest("li")!;
    fireEvent.click(within(teacherRow).getByRole("button", { name: "Freeze" }));
    expect(await findNotice("Position frozen.")).toBeInTheDocument();
    expect(await within(teacherRow).findByText("Frozen")).toBeInTheDocument();

    // Reopen frozen position
    fireEvent.click(within(teacherRow).getByRole("button", { name: "Reopen" }));
    expect(await findNotice("Position reopened.")).toBeInTheDocument();
    expect(await within(teacherRow).findByText("Open")).toBeInTheDocument();

    // Cancel close returns focus to trigger
    const closeTrigger = within(teacherRow).getByRole("button", { name: "Close" });
    closeTrigger.focus();
    fireEvent.click(closeTrigger);
    const cancelDialog = await screen.findByRole("dialog", { name: "Close position" });
    expect(within(cancelDialog).getByText(/Closing is final/)).toBeInTheDocument();
    fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), {
      timeout: 5000,
    });
    expect(document.activeElement).toBe(closeTrigger);

    // Confirm close removes all controls
    fireEvent.click(closeTrigger);
    const closeDialog = await screen.findByRole("dialog", { name: "Close position" });
    fireEvent.click(within(closeDialog).getByRole("button", { name: "Close position" }));

    expect(await findNotice("Position closed.")).toBeInTheDocument();
    expect(await within(teacherRow).findByText("Closed")).toBeInTheDocument();
    expect(within(teacherRow).queryByRole("button", { name: "Freeze" })).not.toBeInTheDocument();
    expect(within(teacherRow).queryByRole("button", { name: "Reopen" })).not.toBeInTheDocument();
    expect(within(teacherRow).queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
  });

  it("moves active employment to left and blocks invalid submissions", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });

    const staffList = await screen.findByRole("list", { name: "Staff employment records" });
    const tomRow = within(staffList)
      .getByText(/Employee RV-002/)
      .closest("li")!;

    // Cancel returns focus to trigger
    const trigger = within(tomRow).getByRole("button", { name: "Change status" });
    trigger.focus();
    fireEvent.click(trigger);
    const cancelDialog = await screen.findByRole("dialog", { name: "Change employment status" });
    fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), {
      timeout: 5000,
    });
    expect(document.activeElement).toBe(trigger);

    // Reopen and verify only allowed next statuses are offered
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Change employment status" });
    const statusSelect = within(dialog).getByLabelText(/New status/);
    const optionValues = Array.from(statusSelect.querySelectorAll("option")).map((o) => o.value);
    expect(optionValues).toEqual(["on_notice", "left"]);

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      fireEvent.change(statusSelect, { target: { value: "left" } });

      // Missing reason and missing end date -> field errors, no request sent
      fireEvent.click(within(dialog).getByRole("button", { name: "Update status" }));
      expect(await within(dialog).findByText("Choose a reason for leaving.")).toBeInTheDocument();
      expect(within(dialog).getByText("Enter an end date.")).toBeInTheDocument();
      expect(fetchSpy).not.toHaveBeenCalled();

      // End date before startDate (2026-09-01) -> field error, no request sent
      fireEvent.change(within(dialog).getByLabelText(/Reason for leaving/), {
        target: { value: "resigned" },
      });
      fireEvent.change(within(dialog).getByLabelText(/End date/), {
        target: { value: "2026-08-31" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Update status" }));
      expect(
        await within(dialog).findByText("End date cannot be before the start date."),
      ).toBeInTheDocument();
      expect(fetchSpy).not.toHaveBeenCalled();

      // Valid end date -> submits and hides control once left
      fireEvent.change(within(dialog).getByLabelText(/End date/), {
        target: { value: "2026-12-01" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Update status" }));

      const notice = await findNotice("Employment status updated.");
      expect(notice.textContent).not.toContain("RV-002");
      expect(await within(tomRow).findByText("Left")).toBeInTheDocument();
      expect(within(tomRow).getByText("Reason: Resigned")).toBeInTheDocument();
      expect(
        within(tomRow).queryByRole("button", { name: "Change status" }),
      ).not.toBeInTheDocument();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("moves onboarding employment to active for Little Steps admin", async () => {
    renderApp(route, { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });

    const staffList = await screen.findByRole("list", { name: "Staff employment records" });
    const arjunRow = within(staffList)
      .getByText(/Employee LS-002/)
      .closest("li")!;
    fireEvent.click(within(arjunRow).getByRole("button", { name: "Change status" }));
    const dialog = await screen.findByRole("dialog", { name: "Change employment status" });
    const statusSelect = within(dialog).getByLabelText(/New status/);
    expect(Array.from(statusSelect.querySelectorAll("option")).map((o) => o.value)).toEqual([
      "active",
    ]);

    fireEvent.click(within(dialog).getByRole("button", { name: "Update status" }));
    expect(await findNotice("Employment status updated.")).toBeInTheDocument();
    expect(await within(arjunRow).findByText("Active")).toBeInTheDocument();
  });

  it("hides all staff write controls when m47.staff.manage is absent", async () => {
    seedRiversideOnboardingTask();
    stripRiversidePermission("m47.staff.manage");
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });

    const staffList = await screen.findByRole("list", { name: "Staff employment records" });
    expect(
      within(staffList).queryByRole("button", { name: "Change status" }),
    ).not.toBeInTheDocument();

    const tomRow = within(staffList)
      .getByText(/Employee RV-002/)
      .closest("li")!;
    fireEvent.click(within(tomRow).getByRole("button", { name: "Onboarding tasks" }));
    const tasks = await within(tomRow).findByRole("list", { name: "Onboarding tasks" });
    expect(within(tasks).getByText("Pending")).toBeInTheDocument();
    expect(within(tasks).queryByRole("button", { name: "Mark done" })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Positions" }));
    const posList = await screen.findByRole("list", { name: "Approved positions" });
    expect(within(posList).queryByRole("button", { name: "Freeze" })).not.toBeInTheDocument();
    expect(within(posList).queryByRole("button", { name: "Reopen" })).not.toBeInTheDocument();
    expect(within(posList).queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
  });

  it("disables staff controls offline and maps 409 conflicts", async () => {
    seedRiversideOnboardingTask();
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });

    const staffList = await screen.findByRole("list", { name: "Staff employment records" });
    const tomRow = within(staffList)
      .getByText(/Employee RV-002/)
      .closest("li")!;
    fireEvent.click(within(tomRow).getByRole("button", { name: "Onboarding tasks" }));
    await within(tomRow).findByRole("button", { name: "Mark done" });

    // Preload Positions tab so it is cached before going offline
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Positions" }));
    const posList = await screen.findByRole("list", { name: "Approved positions" });
    const teacherRow = within(posList).getByText("Subject Teacher").closest("li")!;
    const freezeBtn = within(teacherRow).getByRole("button", { name: "Freeze" });

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      await waitFor(() => expect(freezeBtn).toBeDisabled(), { timeout: 5000 });
      expect(within(teacherRow).getByRole("button", { name: "Close" })).toBeDisabled();
      expect(within(teacherRow).getByText("Connect to make changes")).toBeInTheDocument();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Staff" }));
      const staffOffline = await screen.findByRole("list", { name: "Staff employment records" });
      const tomOffline = within(staffOffline)
        .getByText(/Employee RV-002/)
        .closest("li")!;
      const changeBtnOffline = within(tomOffline).getByRole("button", { name: "Change status" });
      await waitFor(() => expect(changeBtnOffline).toBeDisabled(), { timeout: 5000 });
      expect(within(tomOffline).getByRole("button", { name: "Mark done" })).toBeDisabled();
      expect(screen.getAllByText("Connect to make changes").length).toBeGreaterThanOrEqual(2);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Positions" }));
    const posListOnline = await screen.findByRole("list", { name: "Approved positions" });
    const teacherRowOnline = within(posListOnline).getByText("Subject Teacher").closest("li")!;
    const freezeOnline = within(teacherRowOnline).getByRole("button", { name: "Freeze" });
    await waitFor(() => expect(freezeOnline).toBeEnabled(), { timeout: 5000 });

    // Force a 409 conflict by closing the position in mockDb before clicking Freeze
    const idx = mockDb.positions.findIndex(
      (row) => row.tenantId === TENANT.riverside && row.title === "Subject Teacher",
    );
    mockDb.positions[idx] = { ...mockDb.positions[idx]!, status: "closed" };

    fireEvent.click(freezeOnline);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This position's status cannot be changed that way. Refresh and check its status.",
    );
  });
});
