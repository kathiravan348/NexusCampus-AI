import { EMERGENCY_AI_DRAFT, EMERGENCY_EVENT, mockDb, PERSON, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/emergency";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

describe("M85 writes (Emergency & safety)", () => {
  // The first load of the screen can take longer than one wait on a busy machine.
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M85")?.load();
  }, 20_000);

  it("starts and ends a fire drill, sends a broadcast from an approved draft only, edits a pending draft, and appends to crisis log", async () => {
    const db = freshDb();
    // Add a pending broadcast draft on Northbridge's active drill so we verify pending drafts are not offered
    // in BroadcastDialog and can be edited & accepted on the AI drafts tab.
    mockDb.emergencyAiDrafts.push({
      id: "draft-nb-pending-test",
      tenantId: TENANT.northbridge,
      eventId: EMERGENCY_EVENT.nbShelterDrillActive,
      kind: "broadcast_message",
      aiGenerated: true,
      text: "Pending draft message that must not be sent yet.",
      reasons: ["Active shelter drill on campus"],
      decision: "pending",
      decidedByStaffProfileId: null,
      decidedAt: null,
      createdAt: "2026-12-17T05:02:00Z",
    });

    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });

    // Send a broadcast on the active shelter drill using the edited draft (pending draft must not be offered)
    const activeHeading = await screen.findByRole("heading", { name: "Shelter-in-place drill" }, T);
    const activeCard = activeHeading.closest("li")!;
    fireEvent.click(within(activeCard).getByRole("button", { name: "Send broadcast" }));

    const bDialog = await screen.findByRole("dialog", { name: "Send emergency broadcast" }, T);
    const draftSelect = within(bDialog).getByLabelText<HTMLSelectElement>(/Use a draft/);
    await waitFor(() => expect(draftSelect.options.length).toBe(2), T);
    const draftTexts = Array.from(draftSelect.options).map((o) => o.textContent ?? "");
    expect(draftTexts.some((txt) => txt.includes("Pending draft message"))).toBe(false);
    expect(draftTexts.some((txt) => txt.includes("Shelter-in-place drill in progress"))).toBe(true);

    fireEvent.change(draftSelect, { target: { value: EMERGENCY_AI_DRAFT.nbActiveEdited } });
    const messageInput = within(bDialog).getByLabelText<HTMLTextAreaElement>(/Message/);
    expect(messageInput).toHaveAttribute("readonly");
    expect(messageInput.value).toContain("Shelter-in-place drill in progress");
    fireEvent.click(within(bDialog).getByRole("button", { name: "Send broadcast" }));

    const sentNotice = await screen.findByText("Broadcast sent", {}, T);
    expect(sentNotice.textContent).not.toContain("Shelter-in-place");

    // Edit and accept the pending draft on AI drafts tab (AI draft badge stays visible)
    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI drafts" }));
    const draftList = await screen.findByRole("list", { name: "AI drafts" }, T);
    const pendingCard = (
      await within(draftList).findByText("Pending draft message that must not be sent yet.", {}, T)
    ).closest("li")!;
    expect(pendingCard).toHaveTextContent("AI draft");
    expect(pendingCard).toHaveTextContent("Active shelter drill on campus");

    fireEvent.click(within(pendingCard).getByRole("button", { name: "Edit" }));
    fireEvent.change(within(pendingCard).getByLabelText(/Edited draft text/), {
      target: { value: "Edited shelter update for all rooms." },
    });
    fireEvent.click(within(pendingCard).getByRole("button", { name: "Save and accept" }));
    const editedNotice = await screen.findByText("Draft edited and accepted", {}, T);
    expect(editedNotice.textContent).not.toContain("Edited shelter update");
    await waitFor(() => {
      const updated = within(draftList)
        .getByText("Edited shelter update for all rooms.")
        .closest("li")!;
      expect(updated).toHaveTextContent("AI draft");
      expect(updated).toHaveTextContent("Edited");
    }, T);

    // End the pre-existing active shelter drill, then start a new fire drill
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Events" }));
    const shelterCard = (
      await screen.findByRole("heading", { name: "Shelter-in-place drill" }, T)
    ).closest("li")!;
    fireEvent.click(within(shelterCard).getByRole("button", { name: "End" }));
    expect(await screen.findByText("Event ended", {}, T)).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Start event" }));
    const startDialog = await screen.findByRole("dialog", { name: "Start emergency event" }, T);
    fireEvent.change(within(startDialog).getByLabelText(/Kind/), { target: { value: "fire" } });
    fireEvent.change(within(startDialog).getByLabelText(/Mode/), { target: { value: "drill" } });
    fireEvent.change(within(startDialog).getByLabelText(/Title/), {
      target: { value: "North wing fire drill" },
    });
    fireEvent.click(within(startDialog).getByRole("button", { name: "Start event" }));

    const startedNotice = await screen.findByText("Event started", {}, T);
    expect(startedNotice.textContent).not.toContain("North wing");
    const fireCard = (
      await screen.findByRole("heading", { name: "North wing fire drill" }, T)
    ).closest("li")!;
    expect(fireCard).toHaveTextContent("Active");

    // Add a crisis-log entry on the active fire drill (text never in toast; no edit/delete controls)
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Crisis log" }));
    fireEvent.change(await screen.findByLabelText(/Entry kind/, {}, T), {
      target: { value: "decision" },
    });
    fireEvent.change(screen.getByLabelText(/Entry text/), {
      target: { value: "Secret command note 774" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add entry" }));

    const logNotice = await screen.findByText("Log entry added", {}, T);
    expect(logNotice.textContent).not.toContain("Secret command note 774");
    const logList = await screen.findByRole("list", { name: "Crisis log" }, T);
    expect(await within(logList).findByText("Secret command note 774", {}, T)).toBeVisible();
    expect(within(logList).queryByRole("button")).not.toBeInTheDocument();

    // End the fire drill
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Events" }));
    const activeFireCard = (
      await screen.findByRole("heading", { name: "North wing fire drill" }, T)
    ).closest("li")!;
    fireEvent.click(within(activeFireCard).getByRole("button", { name: "End" }));
    expect(await screen.findByText("Event ended", {}, T)).toBeVisible();
    await waitFor(() => {
      const endedCard = screen
        .getByRole("heading", { name: "North wing fire drill" })
        .closest("li")!;
      expect(endedCard).toHaveTextContent("Ended");
    }, T);
  });

  it("asks for a second confirm before starting a real emergency and disables online-only controls offline", async () => {
    const db = freshDb();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });
      fireEvent.click(await screen.findByRole("button", { name: "Start event" }, T));
      const dialog = await screen.findByRole("dialog", { name: "Start emergency event" }, T);
      fireEvent.change(within(dialog).getByLabelText(/Mode/), { target: { value: "real" } });
      fireEvent.change(within(dialog).getByLabelText(/Title/), {
        target: { value: "Gas leak evacuation" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Start event" }));
      expect(
        await within(dialog).findByText(
          "This starts a real emergency. Confirm that this is not a drill.",
          {},
          T,
        ),
      ).toBeVisible();
      fireEvent.click(within(dialog).getByRole("button", { name: "Confirm real emergency" }));
      expect(await screen.findByText("Event started", {}, T)).toBeVisible();

      // Broadcast stays online-only, while event actions remain available.
      setOnline(online, false);
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThan(0);
      expect(screen.getByRole("button", { name: "End" })).toBeEnabled();
      setOnline(online, true);
      fireEvent.click(screen.getByRole("button", { name: "End" }));
      expect(await screen.findByText("Event ended", {}, T)).toBeVisible();
      setOnline(online, false);
      expect(screen.getByRole("button", { name: "Start event" })).toBeEnabled();
      fireEvent.click(screen.getByRole("button", { name: "Start event" }));
      const offlineDialog = await screen.findByRole("dialog", { name: "Start emergency event" }, T);
      fireEvent.change(within(offlineDialog).getByLabelText(/Title/), {
        target: { value: "Offline drill" },
      });
      fireEvent.click(within(offlineDialog).getByRole("button", { name: "Start event" }));
      expect(await screen.findByText(/Saved on this device/, {}, T)).toBeVisible();
      expect(mockDb.emergencyEvents.some((event) => event.title === "Offline drill")).toBe(false);
      setOnline(online, true);
      expect(await screen.findByRole("heading", { name: "Offline drill" }, T)).toBeVisible();
    } finally {
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("lets a teacher mark a learner safe offline (replaying once on reconnect), release to a linked guardian only, and hides manage/broadcast controls", async () => {
    const db = freshDb();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES, db });
      await screen.findByRole("list", { name: "Events" }, T);
      expect(screen.queryByRole("button", { name: "Start event" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Send broadcast" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "End" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Crisis log" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "AI drafts" })).not.toBeInTheDocument();

      // Muster roll offline: mark learner safe, queued and sent once on reconnect
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Muster roll" }));
      const musterList = await screen.findByRole("list", { name: "Muster roll" }, T);
      const learnerRow = (await within(musterList).findByText("Learner", {}, T)).closest("li")!;
      expect(
        within(learnerRow).queryByRole("button", { name: "Released" }),
      ).not.toBeInTheDocument();

      const countNbMuster = () =>
        mockDb.musterEntries.filter((m) => m.tenantId === TENANT.northbridge).length;
      const beforeOffline = countNbMuster();
      fetchSpy.mockClear();

      setOnline(online, false);
      fireEvent.click(within(learnerRow).getByRole("button", { name: "Safe" }));
      const queuedNotice = await screen.findByText(
        "Saved on this device — sends when back online",
        {},
        T,
      );
      expect(queuedNotice.textContent).not.toContain("Sofia");
      expect(countNbMuster()).toBe(beforeOffline);

      setOnline(online, true);
      await waitFor(() => expect(countNbMuster()).toBe(beforeOffline + 1), T);
      const musterPosts = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.includes("/muster-entries") && method === "POST";
      });
      expect(musterPosts).toHaveLength(1);

      // Reunifications: release Sofia to her linked guardian only (other guardians not offered)
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Reunifications" }));
      fireEvent.click(await screen.findByRole("button", { name: "Release a child" }, T));
      const relDialog = await screen.findByRole("dialog", { name: "Release a child" }, T);
      const learnerSelect = within(relDialog).getByLabelText<HTMLSelectElement>(/Learner/);
      await waitFor(() => expect(learnerSelect).toHaveTextContent("Sofia"), T);
      const sofiaOption = Array.from(learnerSelect.options).find((o) =>
        (o.textContent ?? "").includes("Sofia"),
      )!;
      fireEvent.change(learnerSelect, { target: { value: sofiaOption.value } });

      const collectorSelect = await within(relDialog).findByLabelText<HTMLSelectElement>(
        /^Collector(?! kind)/,
        {},
        T,
      );
      await waitFor(() => expect(collectorSelect.options.length).toBe(2), T);
      const sofiaRel = mockDb.guardianRelationships.find(
        (r) => r.tenantId === TENANT.northbridge && r.learnerPersonId === PERSON.nbSofia,
      )!;
      const otherRel = mockDb.guardianRelationships.find(
        (r) => r.tenantId === TENANT.northbridge && r.learnerPersonId !== PERSON.nbSofia,
      )!;
      const linkedGuardian = mockDb.people.find((p) => p.id === sofiaRel.guardianPersonId)!;
      const otherGuardian = mockDb.people.find((p) => p.id === otherRel.guardianPersonId)!;
      await waitFor(() => expect(collectorSelect).toHaveTextContent(linkedGuardian.legalName), T);
      const collectorLabels = Array.from(collectorSelect.options).map((o) => o.textContent ?? "");
      expect(collectorLabels.some((label) => label.includes(linkedGuardian.legalName))).toBe(true);
      expect(collectorLabels.some((label) => label.includes(otherGuardian.legalName))).toBe(false);

      fireEvent.change(collectorSelect, { target: { value: sofiaRel.guardianPersonId } });
      fireEvent.click(within(relDialog).getByRole("button", { name: "Record release" }));

      const relNotice = await screen.findByText("Release recorded", {}, T);
      expect(relNotice.textContent).not.toContain("Sofia");
      expect(relNotice.textContent).not.toContain(linkedGuardian.legalName);
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("shows no write controls to a guardian", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "guardian"), modules: MODULES });
    await screen.findByRole("list", { name: "Events" }, T);
    expect(screen.queryByRole("button", { name: "Start event" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send broadcast" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "End" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Muster roll" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Reunifications" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Crisis log" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "AI drafts" })).not.toBeInTheDocument();
  });
});
