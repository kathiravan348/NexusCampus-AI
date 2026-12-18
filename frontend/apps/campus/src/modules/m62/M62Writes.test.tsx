import { mockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/wellbeing";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

function setOnlyCustomRole(
  tenantId: string,
  userId: string,
  name: string,
  permissions: readonly string[],
) {
  const roleId = `role-custom-${name.toLowerCase().replace(/\s+/g, "-")}-${tenantId}`;
  const templateRole = mockDb.roles.find((r) => r.tenantId === tenantId)!;
  const templateAssign = mockDb.roleAssignments.find((a) => a.tenantId === tenantId)!;
  mockDb.roles.push({
    ...templateRole,
    id: roleId,
    name,
    system: false,
    permissions: [...permissions],
  });
  for (let i = mockDb.roleAssignments.length - 1; i >= 0; i--) {
    const a = mockDb.roleAssignments[i]!;
    if (a.tenantId === tenantId && a.userId === userId) mockDb.roleAssignments.splice(i, 1);
  }
  mockDb.roleAssignments.push({
    ...templateAssign,
    id: `ra-${roleId}`,
    userId,
    roleId,
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
  });
}

describe("M62 writes (Wellbeing & safeguarding)", () => {
  it("lets a Northbridge teacher open Wellbeing, see only Points, award a point offline, flush once online, and see only own points", async () => {
    const db = freshDb();
    const teacher = persona(TENANT.northbridge, "teacher");
    const nbLearner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
    const onlineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const countPosts = () =>
      fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.endsWith("/behaviour-points") && method === "POST";
      }).length;

    try {
      renderApp(route, { as: teacher, modules: MODULES, db });
      expect(await screen.findByRole("heading", { name: "Points you awarded" }, T)).toBeVisible();
      expect(screen.getByRole("tab", { name: "Points" })).toBeVisible();
      expect(screen.queryByRole("tab", { name: "Incidents" })).not.toBeInTheDocument();

      setOnline(onlineSpy, false);
      // Online-only incident button on Points tab is disabled offline.
      expect(await screen.findByText("Needs a connection", {}, T)).toBeVisible();
      expect(screen.getByRole("button", { name: "Report incident" })).toBeDisabled();

      fireEvent.click(screen.getByRole("button", { name: "Award points" }));
      const dialog = await screen.findByRole("dialog", { name: "Award behaviour points" }, T);
      const learnerSelect = within(dialog).getByLabelText<HTMLSelectElement>(/^Learner/);
      await waitFor(() => expect(learnerSelect.options.length).toBeGreaterThan(1), T);
      fireEvent.change(learnerSelect, { target: { value: nbLearner.id } });
      fireEvent.change(within(dialog).getByLabelText(/Category/), {
        target: { value: "Helpful peer support" },
      });
      fireEvent.change(within(dialog).getByLabelText(/Points/), { target: { value: "4" } });
      fireEvent.change(within(dialog).getByLabelText(/Note/), {
        target: { value: "Assisted new classmate" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Award points" }));

      const queued = await screen.findByText(
        "Saved on this device — sends when back online",
        {},
        T,
      );
      expect(queued.textContent).not.toContain("Assisted new classmate");
      expect(countPosts()).toBe(0);

      setOnline(onlineSpy, true);
      await waitFor(() => expect(countPosts()).toBe(1), T);

      const list = await screen.findByRole("list", { name: "Points" }, T);
      expect(await within(list).findByText("Helpful peer support", {}, T)).toBeVisible();
      // Admin-awarded seed points (e.g. +2 / -3) are not shown to the teacher.
      expect(within(list).queryByText("+2 Positive")).not.toBeInTheDocument();
      expect(within(list).queryByText("-3 Negative")).not.toBeInTheDocument();
    } finally {
      onlineSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });

  it("lets Northbridge admin report a high incident after guardian-notice validation", async () => {
    const db = freshDb();
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Incidents" }, T));
    fireEvent.click(await screen.findByRole("button", { name: "Report incident" }, T));
    const dialog = await screen.findByRole("dialog", { name: "Report behaviour incident" }, T);

    const checkboxes = await within(dialog).findAllByRole("checkbox", {}, T);
    fireEvent.click(checkboxes[0]!);
    fireEvent.change(within(dialog).getByLabelText(/Severity/), { target: { value: "high" } });
    fireEvent.change(within(dialog).getByLabelText(/Place/), {
      target: { value: "Science corridor" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Narrative/), {
      target: { value: "Sealed narrative detail for test" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Report incident" }));
    expect(
      await within(dialog).findByText("Enter when the guardian was notified", {}, T),
    ).toBeVisible();

    fireEvent.change(within(dialog).getByLabelText(/Guardian notified at/), {
      target: { value: "2026-12-18T02:10" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Report incident" }));
    const notice = await screen.findByText("Incident reported", {}, T);
    expect(notice.textContent).not.toContain("Sealed narrative detail");
    expect(await screen.findByText("Place: Science corridor", {}, T)).toBeVisible();
  });

  it("lets a counsellor-only role see only Counselling, add a session and edit own session only", async () => {
    const db = freshDb();
    const user = persona(TENANT.riverside, "teacher");
    setOnlyCustomRole(TENANT.riverside, user.userId, "Counsellor", [
      "m62.counselling.manage",
      "m13.learner.read",
    ]);
    const rvLearner = mockDb.learners.find((l) => l.tenantId === TENANT.riverside)!;
    renderApp(route, { as: user, modules: MODULES, db });

    expect(await screen.findByRole("tab", { name: "Counselling" }, T)).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Points" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Safeguarding" })).not.toBeInTheDocument();
    // Existing seed session belongs to another counsellor, so no Edit button on it.
    await screen.findByRole("list", { name: "Counselling" }, T);
    expect(screen.queryByRole("button", { name: "Edit session" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add session" }));
    const addDlg = await screen.findByRole("dialog", { name: "Add counselling session" }, T);
    const learnerSelect = within(addDlg).getByLabelText<HTMLSelectElement>(/^Learner/);
    await waitFor(() => expect(learnerSelect.options.length).toBeGreaterThan(1), T);
    fireEvent.change(learnerSelect, { target: { value: rvLearner.id } });
    fireEvent.change(within(addDlg).getByLabelText(/Duration/), { target: { value: "45" } });
    fireEvent.change(within(addDlg).getByLabelText(/Notes/), {
      target: { value: "Initial confidential check-in" },
    });
    fireEvent.click(within(addDlg).getByRole("button", { name: "Add session" }));
    const addedNotice = await screen.findByText("Session recorded", {}, T);
    expect(addedNotice.textContent).not.toContain("confidential");

    const editBtn = await screen.findByRole("button", { name: "Edit session" }, T);
    fireEvent.click(editBtn);
    const editDlg = await screen.findByRole("dialog", { name: "Edit counselling session" }, T);
    fireEvent.change(within(editDlg).getByLabelText(/Notes/), {
      target: { value: "Updated confidential notes" },
    });
    fireEvent.click(within(editDlg).getByRole("button", { name: "Edit session" }));
    const updatedNotice = await screen.findByText("Session updated", {}, T);
    expect(updatedNotice.textContent).not.toContain("Updated confidential");
  });

  it("lets a safeguarding-only role open a case, append chronology, close it and see no control on the closed case", async () => {
    const db = freshDb();
    const user = persona(TENANT.northbridge, "teacher");
    setOnlyCustomRole(TENANT.northbridge, user.userId, "Safeguarding lead", [
      "m62.safeguarding.manage",
      "m13.learner.read",
    ]);
    const nbLearner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
    renderApp(route, { as: user, modules: MODULES, db });

    expect(await screen.findByRole("tab", { name: "Safeguarding" }, T)).toBeVisible();
    expect(screen.getByRole("tab", { name: "Risk signals" })).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Points" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Counselling" })).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "Open case" }, T));
    const openDlg = await screen.findByRole("dialog", { name: "Open safeguarding case" }, T);
    const learnerSelect = within(openDlg).getByLabelText<HTMLSelectElement>(/^Learner/);
    await waitFor(() => expect(learnerSelect.options.length).toBeGreaterThan(1), T);
    fireEvent.change(learnerSelect, { target: { value: nbLearner.id } });
    fireEvent.change(within(openDlg).getByLabelText(/Agency reference/), {
      target: { value: "9Z4K" },
    });
    fireEvent.click(within(openDlg).getByRole("button", { name: "Open case" }));
    expect(await screen.findByText("Case opened", {}, T)).toBeVisible();

    const refText = await screen.findByText("Agency reference ends 9Z4K", {}, T);
    const caseCard = refText.closest("li")!;
    fireEvent.click(within(caseCard).getByRole("button", { pressed: false }));
    fireEvent.click(await screen.findByRole("button", { name: "Add chronology entry" }, T));
    const chronDlg = await screen.findByRole("dialog", { name: "Add chronology entry" }, T);
    fireEvent.change(within(chronDlg).getByLabelText(/Entry text/), {
      target: { value: "Secret safeguarding chronology text" },
    });
    fireEvent.click(within(chronDlg).getByRole("button", { name: "Add chronology entry" }));
    const chronNotice = await screen.findByText("Chronology entry added", {}, T);
    expect(chronNotice.textContent).not.toContain("Secret safeguarding");
    expect(await screen.findByText("Secret safeguarding chronology text", {}, T)).toBeVisible();

    fireEvent.click(within(caseCard).getByRole("button", { name: "Update case" }));
    const updateDlg = await screen.findByRole("dialog", { name: "Update safeguarding case" }, T);
    fireEvent.change(within(updateDlg).getByLabelText(/Status/), { target: { value: "closed" } });
    fireEvent.click(within(updateDlg).getByRole("button", { name: "Update case" }));
    expect(await screen.findByText("Case updated", {}, T)).toBeVisible();

    await waitFor(() => {
      const closedCard = screen.getByText("Agency reference ends 9Z4K").closest("li")!;
      expect(
        within(closedCard).queryByRole("button", { name: "Update case" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Add chronology entry" }),
      ).not.toBeInTheDocument();
    }, T);
  });

  it("lets Harmony decide a pending risk signal, switch signals off to empty the list, and disables controls offline", async () => {
    const db = freshDb();
    renderApp(route, { as: persona(TENANT.harmony, "admin"), modules: MODULES, db });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Risk signals" }, T));
    expect(await screen.findByText("Risk signals are on", {}, T)).toBeVisible();

    const actButtons = await screen.findAllByRole("button", { name: "Acted on" }, T);
    fireEvent.click(actButtons[0]!);
    const confirmDlg = await screen.findByRole("dialog", { name: "Mark signal as acted on" }, T);
    fireEvent.click(within(confirmDlg).getByRole("button", { name: "Acted on" }));
    expect(await screen.findByText("Decision recorded", {}, T)).toBeVisible();

    const onlineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      setOnline(onlineSpy, false);
      await waitFor(
        () => expect(screen.getByRole("button", { name: "Switch off" })).toBeDisabled(),
        T,
      );
      setOnline(onlineSpy, true);
      await waitFor(
        () => expect(screen.getByRole("button", { name: "Switch off" })).not.toBeDisabled(),
        T,
      );
    } finally {
      onlineSpy.mockRestore();
    }

    fireEvent.click(screen.getByRole("button", { name: "Switch off" }));
    const offDlg = await screen.findByRole("dialog", { name: "Switch off AI risk signals" }, T);
    fireEvent.click(within(offDlg).getByRole("button", { name: "Switch off" }));
    expect(await screen.findByText("Risk signal setting updated", {}, T)).toBeVisible();
    expect(await screen.findByText("Risk signals are off", {}, T)).toBeVisible();
    expect(await screen.findByText("No risk signals", {}, T)).toBeVisible();
  });

  it("gives a guardian no Wellbeing menu entry and No access on the route", async () => {
    renderApp("/", { as: persona(TENANT.northbridge, "guardian"), modules: MODULES });
    await waitFor(() => {
      const paths = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
      expect(paths).not.toContain(route);
    }, T);
    renderApp(route, { as: persona(TENANT.northbridge, "guardian"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
  });
});
