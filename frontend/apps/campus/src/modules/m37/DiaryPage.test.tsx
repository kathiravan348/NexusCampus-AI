import { LEARNER, mockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { manyLearners } from "../../test/manyLearners";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.littleSteps;
const route = "/teaching/early-years";

/** Yesterday on this device: in the past, within 7 days, and noon keeps the UTC date the same. */
function yesterday() {
  const d = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n, i) => String(n).padStart(i === 0 ? 4 : 2, "0"))
    .join("-");
}

async function openDay(learnerId: string, day: string) {
  fireEvent.change(await screen.findByLabelText("Child"), { target: { value: learnerId } });
  fireEvent.change(screen.getByLabelText("Day"), { target: { value: day } });
}

function consoleSpies() {
  return (["log", "debug", "info", "warn", "error", "trace", "dir", "table"] as const).map((k) =>
    vi.spyOn(console, k),
  );
}

describe("DiaryPage", () => {
  it("lets a carer record a meal and a nap and blocks a nap without an end time", async () => {
    const day = yesterday();
    const note = "Asked for more rice";
    const spies = consoleSpies();
    try {
      renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
      expect(
        await screen.findByRole("heading", { level: 1, name: "Early years diary" }),
      ).toBeInTheDocument();
      await openDay(LEARNER.lsKavya, day);
      expect(await screen.findByText("No entries for this day.")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Record an entry" }));
      fireEvent.change(await screen.findByLabelText("Time"), { target: { value: "12:00" } });
      fireEvent.click(screen.getByRole("radio", { name: "Most" }));
      fireEvent.change(screen.getByRole("textbox", { name: "Note" }), { target: { value: note } });
      fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
      expect(await screen.findByText("Entry saved.")).toBeInTheDocument();
      expect(await screen.findByText(note)).toBeInTheDocument();
      expect(screen.getByText("Amount: Most")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Record an entry" }));
      fireEvent.click(await screen.findByRole("radio", { name: "Nap" }));
      fireEvent.change(screen.getByLabelText("Time"), { target: { value: "13:00" } });
      fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
      expect(
        await screen.findByText("Add when the nap ended, after it started."),
      ).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Nap ended at"), { target: { value: "14:00" } });
      fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
      expect(await screen.findByText(/^Until /)).toBeInTheDocument();
      expect(screen.getAllByText("Staff only")).toHaveLength(2);
      expect(
        mockDb.diaryEntries.filter((e) => e.learnerId === LEARNER.lsKavya && e.date === day),
      ).toHaveLength(2);
      expect(screen.queryByText(/medic|health/i)).not.toBeInTheDocument();
      for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(note);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("queues an entry offline, shows it as waiting and sends it once when back online", async () => {
    const day = yesterday();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
      await openDay(LEARNER.lsIshaan, day);
      expect(await screen.findByText("No entries for this day.")).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);

      online.mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      fireEvent.click(screen.getByRole("button", { name: "Record an entry" }));
      fireEvent.click(await screen.findByRole("radio", { name: "Drink" }));
      fireEvent.click(screen.getByRole("radio", { name: "All" }));
      fireEvent.change(screen.getByLabelText("Time"), { target: { value: "12:00" } });
      fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
      expect(
        await screen.findByText("Saved on this device. It will send when you are back online."),
      ).toBeInTheDocument();
      expect(await screen.findByText("Waiting to send")).toBeInTheDocument();
      expect(screen.getByTestId("last-synced")).toBeInTheDocument();
      const rows = () =>
        mockDb.diaryEntries.filter((e) => e.learnerId === LEARNER.lsIshaan && e.date === day);
      expect(rows()).toHaveLength(0);

      online.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(() => expect(rows()).toHaveLength(1));
      await waitFor(() => expect(screen.queryByText("Waiting to send")).not.toBeInTheDocument());
      expect(await screen.findByText("Drink")).toBeInTheDocument();
      expect(rows()).toHaveLength(1);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });

  it("shows a family member only shared entries of their own children, without recording", async () => {
    const drink = mockDb.diaryEntries.find(
      (e) => e.learnerId === LEARNER.lsIshaan && e.kind === "drink",
    )!;
    const activity = mockDb.diaryEntries.find(
      (e) => e.learnerId === LEARNER.lsIshaan && e.kind === "activity",
    )!;
    activity.sharedWithFamily = false;
    renderApp(route, { as: persona(tenant, "guardian"), modules: MODULES });
    const child = await screen.findByLabelText("Child");
    expect(screen.queryByRole("option", { name: "Kavya Mehta" })).not.toBeInTheDocument();
    expect(await screen.findByRole("option", { name: "Ishaan Rao" })).toBeInTheDocument();
    fireEvent.change(child, { target: { value: LEARNER.lsIshaan } });
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: drink.date } });
    expect(await screen.findByText("Drink")).toBeInTheDocument();
    expect(screen.queryByText(activity.note!)).not.toBeInTheDocument();
    expect(screen.queryByText("Staff only")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record an entry" })).not.toBeInTheDocument();
  });

  it("gives a learner no navigation entry and a no-access state", async () => {
    mockDb.entitlements.push({
      tenantId: TENANT.riverside,
      moduleId: "M37",
      enabled: true,
      source: "plan",
      expiresAt: null,
    });
    renderApp(route, { as: persona(TENANT.riverside, "learner"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Early years diary" })).not.toBeInTheDocument();
  });

  it("waits for a child in a school with many learners", async () => {
    manyLearners();
    mockDb.entitlements.push({
      tenantId: TENANT.riverside,
      moduleId: "M37",
      enabled: true,
      source: "plan",
      expiresAt: null,
    });
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("combobox", { name: "Child" })).toHaveValue("");
    expect(screen.queryByText("The diary could not be loaded.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record an entry" })).not.toBeInTheDocument();
  });
});
