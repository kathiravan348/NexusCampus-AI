import { mockDb, roleId, SUPPORT_PLAN, TENANT, USER } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const route = "/teaching/inclusion";
const coordinator = () => ({ ...persona(tenant, "teacher"), userId: USER.rvAmira });

function consoleSpies() {
  return (["log", "debug", "info", "warn", "error", "trace", "dir", "table"] as const).map((k) =>
    vi.spyOn(console, k),
  );
}

async function openTab(name: string) {
  const tab = await screen.findByRole("tab", { name });
  fireEvent.mouseDown(tab);
  await waitFor(() => expect(tab).toHaveAttribute("aria-selected", "true"));
}

describe("InclusionPage", () => {
  it("lets a coordinator open their own plan and record a session and goal progress", async () => {
    const plan = mockDb.supportPlans.find((p) => p.id === SUPPORT_PLAN.rvReading)!;
    const note = "Read two passages aloud with the prompt card";
    const spies = consoleSpies();
    try {
      renderApp(route, { as: coordinator(), modules: MODULES });
      expect(
        await screen.findByRole("heading", { level: 1, name: "Inclusion support" }),
      ).toBeInTheDocument();
      expect(await screen.findAllByRole("button", { name: "Open plan" })).toHaveLength(1);
      expect(screen.queryByText(plan.needsSummary)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Open plan" }));
      expect(await screen.findByText(plan.needsSummary)).toBeInTheDocument();

      await openTab("Sessions");
      fireEvent.change(await screen.findByLabelText("Session date"), {
        target: { value: "2099-01-01" },
      });
      fireEvent.change(screen.getByLabelText("Minutes"), { target: { value: "30" } });
      fireEvent.click(screen.getByRole("button", { name: "Save session" }));
      expect(
        await screen.findByText("Choose a date from the plan start up to today."),
      ).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Session date"), { target: { value: "2026-09-20" } });
      fireEvent.change(screen.getByRole("textbox", { name: "Note" }), { target: { value: note } });
      fireEvent.click(screen.getByRole("button", { name: "Save session" }));
      expect(await screen.findByText("30 minutes")).toBeInTheDocument();
      expect(screen.getByText(note, { selector: "p" })).toBeInTheDocument();

      await openTab("Progress");
      fireEvent.click(await screen.findByRole("radio", { name: "Achieved" }));
      fireEvent.change(screen.getByLabelText("Recorded on"), { target: { value: "2026-09-21" } });
      fireEvent.click(screen.getByRole("button", { name: "Save progress" }));
      expect(await screen.findByText("Saved.")).toBeInTheDocument();
      await waitFor(() =>
        expect(mockDb.goalProgress.some((p) => p.recordedOn === "2026-09-21")).toBe(true),
      );
      expect(await screen.findByText("Achieved", { selector: "span" })).toBeInTheDocument();

      for (const spy of spies) {
        const calls = JSON.stringify(spy.mock.calls);
        expect(calls).not.toContain(note);
        expect(calls).not.toContain(plan.needsSummary);
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("shows a plan manager every tenant plan and no record forms on a plan under review", async () => {
    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    const open = await screen.findAllByRole("button", { name: "Open plan" });
    expect(open).toHaveLength(2);
    const list = screen.getByRole("list", { name: "Support plans" });
    const review = within(list).getByText("Under review").closest("li")!;
    fireEvent.click(within(review).getByRole("button", { name: "Open plan" }));
    await openTab("Sessions");
    expect(await screen.findByText(/^Practised|No sessions recorded yet\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save session" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to plans" }));
    expect(await screen.findAllByRole("button", { name: "Open plan" })).toHaveLength(2);
  });

  it("keeps cached plans readable offline and disables recording", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as: coordinator(), modules: MODULES });
      fireEvent.click(await screen.findByRole("button", { name: "Open plan" }));
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
      online.mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      await openTab("Sessions");
      expect(await screen.findByText("Recording needs a connection.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save session" })).toBeDisabled();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });

  it.each(["guardian", "learner"] as const)("gives a %s no access", async (role) => {
    renderApp(route, { as: persona(tenant, role), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Inclusion support" })).not.toBeInTheDocument();
  });

  it("gives staff without the plan permission no access", async () => {
    const role = mockDb.roles.find((r) => r.id === roleId(tenant, "teacher"))!;
    role.permissions = role.permissions.filter((p) => p !== "m38.plan.read");
    renderApp(route, { as: coordinator(), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
  });
});
