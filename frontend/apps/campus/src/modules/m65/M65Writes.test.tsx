import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/sports";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

function postsTo(calls: readonly (readonly unknown[])[], path: string) {
  return calls.filter(([req, init]) => {
    const url = req instanceof Request ? req.url : String(req);
    const method = req instanceof Request ? req.method : (init as RequestInit | undefined)?.method;
    return url.includes(path) && method === "POST";
  });
}

function setField(scope: HTMLElement, label: RegExp, value: string) {
  fireEvent.change(within(scope).getByLabelText(label), { target: { value } });
}

function nbLearnerNames(): string[] {
  return mockDb.learners
    .filter((l) => l.tenantId === TENANT.northbridge)
    .map((l) => {
      const p = mockDb.people.find((person) => person.id === l.personId);
      return p?.preferredName ?? p?.legalName ?? "";
    })
    .filter(Boolean);
}

function assertLiveRegionsClean(forbidden: readonly string[]) {
  const regions = document.querySelectorAll('[role="status"], [aria-live]');
  const combined = [...regions].map((el) => el.textContent ?? "").join(" ");
  for (const term of forbidden) {
    expect(combined).not.toContain(term);
    expect(document.title).not.toContain(term);
  }
}

async function openAttendanceSave(card: HTMLElement) {
  const openBtn = await within(card).findByRole("button", { name: "Record attendance" }, T);
  await waitFor(() => expect(openBtn).toBeEnabled(), T);
  fireEvent.click(openBtn);
  const dialog = await screen.findByRole("dialog", { name: "Record training attendance" }, T);
  const saveBtn = within(dialog).getByRole("button", { name: "Save attendance" });
  await waitFor(() => expect(saveBtn).toBeEnabled(), T);
  return { dialog, saveBtn };
}

afterEach(() => {
  resetMockDb();
});

describe("M65 writes (Sports & athletics)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M65")?.load();
  }, 20_000);

  it("lets a Northbridge admin add a team, set its squad (rejecting two captains), add a fixture, record a result, add a contribution, add a session, record attendance and add a fitness entry", async () => {
    const learnerNames = nbLearnerNames();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });

      // 1. Add team
      fireEvent.click(await screen.findByRole("button", { name: "Add team" }, T));
      const teamDialog = await screen.findByRole("dialog", { name: "Add sports team" }, T);
      setField(teamDialog, /^Sport/, "Hockey");
      setField(teamDialog, /Team name/, "Northbridge U16 Hockey");
      fireEvent.click(within(teamDialog).getByRole("button", { name: "Save team" }));
      expect(await screen.findByText("Team added", {}, T)).toBeVisible();

      // 2. Set squad: two captains show field error and send nothing; one captain saves
      const hockeyCard = (await screen.findByText("Northbridge U16 Hockey", {}, T)).closest("li")!;
      fireEvent.click(within(hockeyCard).getByRole("button", { name: "Set squad" }));
      const squadDialog = await screen.findByRole("dialog", { name: "Set squad" }, T);
      const addLearnerBtn = await within(squadDialog).findByRole(
        "button",
        { name: "Add learner" },
        T,
      );
      fireEvent.click(addLearnerBtn);
      fireEvent.click(addLearnerBtn);
      fireEvent.click(within(squadDialog).getByRole("switch", { name: "Captain 1" }));
      fireEvent.click(within(squadDialog).getByRole("switch", { name: "Captain 2" }));
      fetchSpy.mockClear();
      fireEvent.click(within(squadDialog).getByRole("button", { name: "Save squad" }));
      expect(
        await within(squadDialog).findByText("A team can have only one captain", {}, T),
      ).toBeVisible();
      expect(postsTo(fetchSpy.mock.calls, "/squad")).toHaveLength(0);

      fireEvent.click(within(squadDialog).getByRole("switch", { name: "Captain 2" }));
      fireEvent.click(within(squadDialog).getByRole("button", { name: "Save squad" }));
      expect(await screen.findByText("Squad updated", {}, T)).toBeVisible();
      assertLiveRegionsClean(learnerNames);

      // 3. Add fixture, record result (server outcome shows; controls gone), add contribution
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Fixtures" }));
      fireEvent.click(await screen.findByRole("button", { name: "Add fixture" }, T));
      const fixDialog = await screen.findByRole("dialog", { name: "Add fixture" }, T);
      const teamSel = within(fixDialog).getByLabelText<HTMLSelectElement>(/^Team/);
      const hockeyOpt = [...teamSel.options].find((o) => o.text === "Northbridge U16 Hockey")!;
      fireEvent.change(teamSel, { target: { value: hockeyOpt.value } });
      setField(fixDialog, /Opponent name/, "Westfield College");
      setField(fixDialog, /Venue/, "Main Astro");
      fireEvent.click(within(fixDialog).getByRole("button", { name: "Save fixture" }));
      expect(await screen.findByText("Fixture added", {}, T)).toBeVisible();

      const fixCard = (await screen.findByText(/Westfield College/, {}, T)).closest("li")!;
      fireEvent.click(within(fixCard).getByRole("button", { name: "Record result" }));
      const resDialog = await screen.findByRole("dialog", { name: "Record result" }, T);
      setField(resDialog, /Our score/, "4");
      setField(resDialog, /Opponent score/, "1");
      fireEvent.click(within(resDialog).getByRole("button", { name: "Save result" }));
      expect(await screen.findByText("Result recorded", {}, T)).toBeVisible();
      assertLiveRegionsClean(["4", "1", "Westfield College"]);
      expect(await within(fixCard).findByText("Win", {}, T)).toBeVisible();
      expect(
        within(fixCard).queryByRole("button", { name: "Record result" }),
      ).not.toBeInTheDocument();
      expect(within(fixCard).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();

      fireEvent.click(within(fixCard).getByRole("button", { name: "Add contribution" }));
      const contribDialog = await screen.findByRole(
        "dialog",
        { name: "Add match contribution" },
        T,
      );
      setField(contribDialog, /Count or value/, "2");
      setField(contribDialog, /Minute/, "37");
      fireEvent.click(within(contribDialog).getByRole("button", { name: "Save contribution" }));
      expect(await screen.findByText("Contribution recorded", {}, T)).toBeVisible();
      assertLiveRegionsClean([...learnerNames, "37"]);

      // 4. Add training session and record attendance online
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Training" }));
      fireEvent.click(await screen.findByRole("button", { name: "Add session" }, T));
      const sessDialog = await screen.findByRole("dialog", { name: "Add training session" }, T);
      const sessTeamSel = within(sessDialog).getByLabelText<HTMLSelectElement>(/^Team/);
      const sessHockeyOpt = [...sessTeamSel.options].find(
        (o) => o.text === "Northbridge U16 Hockey",
      )!;
      fireEvent.change(sessTeamSel, { target: { value: sessHockeyOpt.value } });
      setField(sessDialog, /Session focus/, "Penalty corners");
      fireEvent.click(within(sessDialog).getByRole("button", { name: "Save session" }));
      expect(await screen.findByText("Training session added", {}, T)).toBeVisible();

      const sessCard = (await screen.findByText("Penalty corners", {}, T)).closest("li")!;
      const { saveBtn } = await openAttendanceSave(sessCard);
      fireEvent.click(saveBtn);
      expect(await screen.findByText("Attendance recorded", {}, T)).toBeVisible();
      assertLiveRegionsClean(learnerNames);

      // 5. Fitness entry: future date rejected client-side; valid entry saved with clean live region
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Fitness" }));
      fireEvent.click(await screen.findByRole("button", { name: "New fitness entry" }, T));
      const fitDialog = await screen.findByRole("dialog", { name: "New fitness entry" }, T);
      setField(fitDialog, /Test name/, "Beep test");
      setField(fitDialog, /^Value/, "11.8");
      setField(fitDialog, /Tested on/, "2099-01-01");
      setField(fitDialog, /Note/, "Private recovery check");
      fetchSpy.mockClear();
      fireEvent.click(within(fitDialog).getByRole("button", { name: "Save fitness entry" }));
      expect(
        await within(fitDialog).findByText("Tested date cannot be in the future", {}, T),
      ).toBeVisible();
      expect(postsTo(fetchSpy.mock.calls, "/fitness-records")).toHaveLength(0);

      setField(fitDialog, /Tested on/, "2026-12-18");
      fireEvent.click(within(fitDialog).getByRole("button", { name: "Save fitness entry" }));
      expect(await screen.findByText("Fitness entry saved", {}, T)).toBeVisible();
      assertLiveRegionsClean([...learnerNames, "11.8", "Beep test", "Private recovery check"]);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("queues training attendance offline and sends exactly one POST when back online, while disabling other write buttons offline", async () => {
    const learnerNames = nbLearnerNames();
    const nbTeam = mockDb.sportTeams.find((t) => t.tenantId === TENANT.northbridge && t.active)!;
    if (nbTeam.squad.length === 0) {
      const nbLearner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
      nbTeam.squad.push({ learnerId: nbLearner.id, position: "Guard", captain: true });
    }
    mockDb.trainingSessions.push({
      id: "ts-nb-offline-test",
      tenantId: TENANT.northbridge,
      teamId: nbTeam.id,
      startsAt: "2026-12-18T16:00:00Z",
      durationMinutes: 60,
      focus: "Offline pitch drills",
      coachStaffProfileId: nbTeam.coachStaffProfileIds[0]!,
    });

    const db = freshDb();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Training" }, T));
      const sessCard = (await screen.findByText("Offline pitch drills", {}, T)).closest("li")!;
      const { dialog: primeDialog } = await openAttendanceSave(sessCard);
      fireEvent.click(within(primeDialog).getByRole("button", { name: "Cancel" }));

      const countAtt = () =>
        mockDb.trainingAttendance.filter((a) => a.tenantId === TENANT.northbridge).length;
      const beforeOffline = countAtt();
      fetchSpy.mockClear();

      setOnline(online, false);
      expect(screen.getByRole("button", { name: "Add session" })).toBeDisabled();
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThan(0);

      const { saveBtn } = await openAttendanceSave(sessCard);
      fireEvent.click(saveBtn);
      const queuedMsg = "Saved on this device — sends when back online";
      expect(await screen.findByText(queuedMsg, {}, T)).toBeVisible();
      assertLiveRegionsClean(learnerNames);
      expect(countAtt()).toBe(beforeOffline);

      setOnline(online, true);
      await waitFor(() => expect(countAtt()).toBe(beforeOffline + 1), T);
      expect(postsTo(fetchSpy.mock.calls, "/training-attendance")).toHaveLength(1);

      setOnline(online, false);
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Teams" }));
      expect(await screen.findByRole("button", { name: "Add team" }, T)).toBeDisabled();
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Fitness" }));
      expect(await screen.findByRole("button", { name: "New fitness entry" }, T)).toBeDisabled();
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });
});
