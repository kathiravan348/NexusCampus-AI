import { LEARNER, mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/internships";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

function requestsTo(calls: readonly (readonly unknown[])[], method: string, path: string) {
  return calls.filter(([req, init]) => {
    const url = req instanceof Request ? req.url : String(req);
    const m = req instanceof Request ? req.method : (init as RequestInit | undefined)?.method;
    return url.includes(path) && m === method;
  });
}

function setField(scope: HTMLElement, label: RegExp, value: string) {
  fireEvent.change(within(scope).getByLabelText(label), { target: { value } });
}

function nbLearnerNames(): string[] {
  return mockDb.learners
    .filter((l) => l.tenantId === TENANT.northbridge)
    .map((l) => mockDb.people.find((p) => p.id === l.personId))
    .map((p) => p?.preferredName ?? p?.legalName ?? "")
    .filter(Boolean);
}

function assertLiveRegionsClean(forbidden: readonly string[]) {
  const combined = [...document.querySelectorAll('[role="status"], [aria-live]')]
    .map((el) => el.textContent ?? "")
    .join(" ");
  for (const term of forbidden) {
    expect(combined).not.toContain(term);
    expect(document.title).not.toContain(term);
  }
}

function asNbLearner(learnerId: string) {
  const nb = TENANT.northbridge;
  const learner = mockDb.learners.find((r) => r.id === learnerId)!;
  const user = mockDb.users.find((r) => r.tenantId === nb && r.personId === learner.personId)!;
  user.status = "active";
  const tpl = mockDb.roleAssignments.find(
    (r) => r.tenantId === nb && r.roleId === roleId(nb, "learner"),
  )!;
  mockDb.roleAssignments = mockDb.roleAssignments.filter((r) => r.userId !== user.id);
  mockDb.roleAssignments.push({ ...tpl, id: "m68-writes-learner", userId: user.id });
  return {
    tenantId: nb,
    userId: user.id,
    roleId: roleId(nb, "learner"),
    labelKey: "m02.persona.learner",
  };
}

function unusedMondays(internshipId: string, count: number): string[] {
  const row = mockDb.internships.find((i) => i.id === internshipId)!;
  const used = new Set(
    mockDb.logbookEntries.filter((e) => e.internshipId === internshipId).map((e) => e.weekStarting),
  );
  const found: string[] = [];
  for (
    const d = new Date(`${row.startsOn}T00:00:00Z`);
    d.toISOString().slice(0, 10) <= row.endsOn && found.length < count;
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    const iso = d.toISOString().slice(0, 10);
    if (d.getUTCDay() === 1 && !used.has(iso)) found.push(iso);
  }
  return found;
}

afterEach(() => resetMockDb());

describe("M68 writes (Internships & apprenticeships)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M68")?.load();
  }, 20_000);

  it("lets a Northbridge admin add, start, edit, guard termination, enter an employer review and edit-accept a summary", async () => {
    const learnerNames = nbLearnerNames();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });

      // 1. Add internship: end before start shows field error and sends nothing
      fireEvent.click(await screen.findByRole("button", { name: "Add internship" }, T));
      const addDialog = await screen.findByRole("dialog", { name: "Add internship" }, T);
      setField(addDialog, /Host organisation/, "Redwood Robotics");
      setField(addDialog, /^Role/, "Embedded Intern");
      setField(addDialog, /Workplace supervisor/, "Dana Park");
      setField(addDialog, /Supervisor email/, "dana@redwood.example");
      setField(addDialog, /Start date/, "2027-03-01");
      setField(addDialog, /End date/, "2027-02-01");
      setField(addDialog, /Required hours/, "200");
      fetchSpy.mockClear();
      fireEvent.click(within(addDialog).getByRole("button", { name: "Save internship" }));
      expect(
        await within(addDialog).findByText("End date cannot be before start date", {}, T),
      ).toBeVisible();
      expect(requestsTo(fetchSpy.mock.calls, "POST", "/internships")).toHaveLength(0);

      setField(addDialog, /End date/, "2027-06-01");
      setField(addDialog, /Monthly stipend/, "500");
      setField(addDialog, /Currency/, "GBP");
      fireEvent.click(within(addDialog).getByRole("button", { name: "Save internship" }));
      expect(await screen.findByText("Internship added", {}, T)).toBeVisible();
      assertLiveRegionsClean([...learnerNames, "Redwood Robotics", "dana@redwood.example"]);

      // 2. Start it, edit it, and verify terminate requires a reason
      const card = (await screen.findByText("Redwood Robotics", {}, T)).closest("li")!;
      fireEvent.click(within(card).getByRole("button", { name: "Start" }));
      expect(await screen.findByText("Internship started", {}, T)).toBeVisible();
      expect(await within(card).findByText("Active", {}, T)).toBeVisible();

      fireEvent.click(within(card).getByRole("button", { name: "Edit" }));
      const editDialog = await screen.findByRole("dialog", { name: "Edit internship" }, T);
      setField(editDialog, /^Role/, "Firmware Intern");
      fireEvent.click(within(editDialog).getByRole("button", { name: "Save internship" }));
      expect(await screen.findByText("Internship updated", {}, T)).toBeVisible();
      expect(await within(card).findByText("Firmware Intern", {}, T)).toBeVisible();

      fireEvent.click(within(card).getByRole("button", { name: "Terminate" }));
      const termDialog = await screen.findByRole("dialog", { name: "Terminate internship" }, T);
      fetchSpy.mockClear();
      fireEvent.click(within(termDialog).getByRole("button", { name: "Confirm termination" }));
      expect(
        await within(termDialog).findByText(/Enter a termination reason/, {}, T),
      ).toBeVisible();
      expect(requestsTo(fetchSpy.mock.calls, "PATCH", "/internships/")).toHaveLength(0);
      fireEvent.click(within(termDialog).getByRole("button", { name: "Cancel" }));

      // 3. Enter mid-point employer review: duplicate criterion rejected before sending
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Reviews" }));
      fireEvent.click(await screen.findByRole("button", { name: "Enter employer review" }, T));
      const revDialog = await screen.findByRole("dialog", { name: "Enter employer review" }, T);
      expect(
        within(revDialog).getByText("Entered by the mentor as the employer gave it."),
      ).toBeVisible();
      const intSel = within(revDialog).getByLabelText<HTMLSelectElement>(/^Internship/);
      const redwoodOpt = [...intSel.options].find((o) => o.text.includes("Redwood Robotics"))!;
      fireEvent.change(intSel, { target: { value: redwoodOpt.value } });
      setField(revDialog, /Criterion 1/, "Communication");
      fireEvent.click(within(revDialog).getByRole("button", { name: "Add criterion" }));
      setField(revDialog, /Criterion 2/, "Communication");
      fetchSpy.mockClear();
      fireEvent.click(within(revDialog).getByRole("button", { name: "Save review" }));
      expect(
        await within(revDialog).findByText("Each criterion must be unique", {}, T),
      ).toBeVisible();
      expect(requestsTo(fetchSpy.mock.calls, "POST", "/employer-reviews")).toHaveLength(0);

      setField(revDialog, /Criterion 2/, "Problem solving");
      setField(revDialog, /Comments/, "Strong debugging discipline.");
      fireEvent.click(within(revDialog).getByRole("button", { name: "Save review" }));
      expect(await screen.findByText("Employer review saved", {}, T)).toBeVisible();
      assertLiveRegionsClean([...learnerNames, "Communication", "Strong debugging discipline."]);

      // 4. Decide pending AI summary as edited with text; AI label stays
      fireEvent.mouseDown(screen.getByRole("tab", { name: "AI summaries" }));
      const sumList = await screen.findByRole("list", { name: "AI summaries" }, T);
      const pendingCard = (await within(sumList).findByText("Pending", {}, T)).closest("li")!;
      fireEvent.click(within(pendingCard).getByRole("button", { name: "Review summary" }));
      const sumDialog = await screen.findByRole("dialog", { name: "Review AI logbook summary" }, T);
      setField(sumDialog, /Edited summary/, "Mentor-verified summary of weeks 1-3.");
      fireEvent.click(within(sumDialog).getByRole("button", { name: "Edit and accept" }));
      expect(await screen.findByText("Summary decision saved", {}, T)).toBeVisible();
      assertLiveRegionsClean([...learnerNames, "Mentor-verified summary of weeks 1-3."]);
      expect(await within(sumList).findByText("Edited", {}, T)).toBeVisible();
      expect(within(sumList).getAllByText("AI suggestion — a person decides").length).toBe(3);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("lets the learner write, edit, submit, and queue offline logbook weeks; admin returns, learner resubmits, admin approves; disables other writes offline", async () => {
    const learnerNames = nbLearnerNames();
    const sofiaInternship = mockDb.internships.find(
      (i) =>
        i.tenantId === TENANT.northbridge &&
        i.learnerId === LEARNER.nbSofia &&
        i.status === "active",
    )!;
    const [mondayA, mondayB] = unusedMondays(sofiaInternship.id, 2);
    const tuesdayA = new Date(Date.parse(`${mondayA}T00:00:00Z`) + 86_400_000)
      .toISOString()
      .slice(0, 10);

    const db = freshDb();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      // Learner writes draft (Tuesday rejected), edits, submits, then saves another week offline
      const learnerRun = renderApp(route, {
        as: asNbLearner(LEARNER.nbSofia),
        modules: MODULES,
        db,
      });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Logbook" }, T));
      const writeBtn = await screen.findByRole("button", { name: "Write week" }, T);
      await waitFor(() => expect(writeBtn).toBeEnabled(), T);
      fireEvent.click(writeBtn);

      const writeDialog = await screen.findByRole("dialog", { name: "Write logbook week" }, T);
      setField(writeDialog, /Week starting/, tuesdayA);
      setField(writeDialog, /Tasks completed/, "Built parser tests");
      setField(writeDialog, /Learning reflection/, "Learned schema validation");
      setField(writeDialog, /^Hours/, "32");
      fetchSpy.mockClear();
      fireEvent.click(within(writeDialog).getByRole("button", { name: "Save draft" }));
      expect(
        await within(writeDialog).findByText("Choose a Monday within the internship dates", {}, T),
      ).toBeVisible();
      expect(requestsTo(fetchSpy.mock.calls, "POST", "/logbook-entries")).toHaveLength(0);

      setField(writeDialog, /Week starting/, mondayA!);
      fireEvent.click(within(writeDialog).getByRole("button", { name: "Save draft" }));
      expect(await screen.findByText("Week saved", {}, T)).toBeVisible();
      assertLiveRegionsClean([...learnerNames, "Built parser tests", "Learned schema validation"]);

      const savedRow = mockDb.logbookEntries.find((e) => e.weekStarting === mondayA)!;
      const cards = await screen.findAllByRole("button", { name: "Edit" }, T);
      fireEvent.click(cards[cards.length - 1]!);
      const editDialog = await screen.findByRole("dialog", { name: "Edit logbook week" }, T);
      setField(editDialog, /Tasks completed/, "Built parser tests and docs");
      fireEvent.click(within(editDialog).getByRole("button", { name: "Submit" }));
      expect(await screen.findByText("Week submitted", {}, T)).toBeVisible();
      expect(mockDb.logbookEntries.find((e) => e.weekStarting === mondayA)?.clientId).toBe(
        savedRow.clientId,
      );

      // Offline save queues and sends exactly one POST when back online
      fetchSpy.mockClear();
      setOnline(online, false);
      fireEvent.click(screen.getByRole("button", { name: "Write week" }));
      const offDialog = await screen.findByRole("dialog", { name: "Write logbook week" }, T);
      setField(offDialog, /Week starting/, mondayB!);
      setField(offDialog, /Tasks completed/, "Offline lab notes");
      setField(offDialog, /Learning reflection/, "Offline reflection");
      setField(offDialog, /^Hours/, "24");
      fireEvent.click(within(offDialog).getByRole("button", { name: "Save draft" }));
      expect(
        await screen.findByText("Saved on this device — sends when back online", {}, T),
      ).toBeVisible();
      assertLiveRegionsClean([...learnerNames, "Offline lab notes", "Offline reflection"]);
      expect(requestsTo(fetchSpy.mock.calls, "POST", "/logbook-entries")).toHaveLength(0);

      setOnline(online, true);
      await waitFor(
        () => expect(mockDb.logbookEntries.some((e) => e.weekStarting === mondayB)).toBe(true),
        T,
      );
      expect(requestsTo(fetchSpy.mock.calls, "POST", "/logbook-entries")).toHaveLength(1);
      learnerRun.unmount();

      // Admin returns submitted week with comment, checks offline disables online-only buttons
      const adminRun = renderApp(route, {
        as: persona(TENANT.northbridge, "admin"),
        modules: MODULES,
      });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Logbook" }, T));
      const logList = await screen.findByRole("list", { name: "Logbook" }, T);
      const submittedCard = (await within(logList).findAllByText("Submitted", {}, T))[0]!.closest(
        "li",
      )!;
      fireEvent.click(within(submittedCard).getByRole("button", { name: "Return" }));
      const retDialog = await screen.findByRole("dialog", { name: "Return logbook week" }, T);
      setField(retDialog, /Supervisor comment/, "Add test coverage details.");
      fireEvent.click(within(retDialog).getByRole("button", { name: "Return week" }));
      expect(await screen.findByText("Week returned", {}, T)).toBeVisible();
      assertLiveRegionsClean([...learnerNames, "Add test coverage details."]);

      // Prime AI summaries tab while online so cached rows stay visible offline
      fireEvent.mouseDown(screen.getByRole("tab", { name: "AI summaries" }));
      await screen.findByRole("button", { name: "Review summary" }, T);

      // Offline disables admin write controls across tabs
      setOnline(online, false);
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThan(0);
      expect(screen.getByRole("button", { name: "Review summary" })).toBeDisabled();
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Internships" }));
      expect(await screen.findByRole("button", { name: "Add internship" }, T)).toBeDisabled();
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Reviews" }));
      expect(
        await screen.findByRole("button", { name: "Enter employer review" }, T),
      ).toBeDisabled();
      setOnline(online, true);
      adminRun.unmount();

      // Learner resubmits returned week, then admin approves it (no edit/review controls after)
      const learnerRun2 = renderApp(route, { as: asNbLearner(LEARNER.nbSofia), modules: MODULES });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Logbook" }, T));
      const learnerLogList = await screen.findByRole("list", { name: "Logbook" }, T);
      const returnedCard = (
        await within(learnerLogList).findAllByText("Returned", {}, T)
      )[0]!.closest("li")!;
      const editReturned = within(returnedCard).getByRole("button", { name: "Edit" });
      await waitFor(() => expect(editReturned).toBeEnabled(), T);
      fireEvent.click(editReturned);
      const resubDialog = await screen.findByRole("dialog", { name: "Edit logbook week" }, T);
      fireEvent.click(within(resubDialog).getByRole("button", { name: "Submit" }));
      expect(await screen.findByText("Week submitted", {}, T)).toBeVisible();
      learnerRun2.unmount();

      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Logbook" }, T));
      const adminList = await screen.findByRole("list", { name: "Logbook" }, T);
      const approveCard = (await within(adminList).findAllByText("Submitted", {}, T))[0]!.closest(
        "li",
      )!;
      fireEvent.click(within(approveCard).getByRole("button", { name: "Approve" }));
      expect(await screen.findByText("Week approved", {}, T)).toBeVisible();
      expect(
        within(approveCard).queryByRole("button", { name: "Approve" }),
      ).not.toBeInTheDocument();
      expect(within(approveCard).queryByRole("button", { name: "Return" })).not.toBeInTheDocument();
      expect(within(approveCard).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });
});
