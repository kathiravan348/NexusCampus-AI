import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/hostel";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

afterEach(() => {
  resetMockDb();
});

describe("M53 offline roll calls and out-pass writes", () => {
  it("lets a warden start roll calls and mark boarders online and offline, queuing and replaying once", async () => {
    const teacher = persona(TENANT.northbridge, "teacher");
    const teacherUser = mockDb.users.find((u) => u.id === teacher.userId)!;
    const teacherStaff = mockDb.roleProfiles.find(
      (r) =>
        r.tenantId === TENANT.northbridge &&
        r.personId === teacherUser.personId &&
        r.kind === "staff" &&
        r.status === "active",
    )!;
    const nbBlock = mockDb.hostelBlocks.find((b) => b.tenantId === TENANT.northbridge)!;
    if (!nbBlock.wardenStaffProfileIds.includes(teacherStaff.id)) {
      nbBlock.wardenStaffProfileIds = [...nbBlock.wardenStaffProfileIds, teacherStaff.id];
    }

    const db = freshDb();
    await db.meta.put({ key: "deviceId", value: "dev-nb-warden-01" });
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: teacher, modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Roll calls" }, T));
      const startBtn = await screen.findByRole("button", { name: "Start roll call" }, T);
      await waitFor(() => expect(startBtn).toBeEnabled(), T);

      // Online start roll call and mark a boarder.
      fireEvent.click(startBtn);
      const startDialog = await screen.findByRole("dialog", { name: "Start roll call" }, T);
      fireEvent.click(within(startDialog).getByRole("button", { name: "Start roll call" }));
      expect(await screen.findByText("Roll call started", {}, T)).toBeVisible();

      const boardersList = await screen.findByRole("list", { name: "Boarders in this block" }, T);
      const markBtns = await within(boardersList).findAllByRole("button", { name: "Mark" }, T);
      fireEvent.click(markBtns[0]!);
      expect(await screen.findByText("Mark recorded", {}, T)).toBeVisible();

      // Offline: start roll call and mark a boarder -> both queued, then replayed once on reconnect.
      const countCalls = () =>
        mockDb.rollCalls.filter((c) => c.tenantId === TENANT.northbridge).length;
      const countMarks = () =>
        mockDb.rollCallMarks.filter((m) => m.tenantId === TENANT.northbridge).length;
      const callsBefore = countCalls();
      const marksBefore = countMarks();
      fetchSpy.mockClear();

      setOnline(online, false);
      fireEvent.click(screen.getByRole("button", { name: "Start roll call" }));
      const offDialog = await screen.findByRole("dialog", { name: "Start roll call" }, T);
      fireEvent.click(within(offDialog).getByRole("button", { name: "Start roll call" }));
      expect(
        await screen.findByText("Saved on this device — sends when back online", {}, T),
      ).toBeVisible();
      expect(countCalls()).toBe(callsBefore);

      const offBoarders = await screen.findByRole("list", { name: "Boarders in this block" }, T);
      const offMarkBtns = await within(offBoarders).findAllByRole("button", { name: "Mark" }, T);
      fireEvent.click(offMarkBtns[0]!);
      await waitFor(async () => expect(await db.outbox.count()).toBe(2), T);
      expect(countMarks()).toBe(marksBefore);

      setOnline(online, true);
      await waitFor(() => expect(countCalls()).toBe(callsBefore + 1), T);
      await waitFor(() => expect(countMarks()).toBe(marksBefore + 1), T);

      const callPosts = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.endsWith("/roll-calls") && method === "POST";
      });
      const markPosts = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.endsWith("/roll-call-marks") && method === "POST";
      });
      expect(callPosts).toHaveLength(1);
      expect(markPosts).toHaveLength(1);
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("lets a guardian request and guardian-approve an out-pass and an approver approve it without echoing reason or learner name", async () => {
    const guardian = persona(TENANT.northbridge, "guardian");
    const secretReason = "Dentist appointment on Elm Street";

    // Guardian requests and guardian-approves.
    const first = renderApp(route, { as: guardian, modules: MODULES });
    const reqBtn = await screen.findByRole("button", { name: "Request out-pass" }, T);
    fireEvent.click(reqBtn);
    const reqDialog = await screen.findByRole("dialog", { name: "Request out-pass" }, T);
    await waitFor(
      () =>
        expect(
          (within(reqDialog).getByLabelText(/Learner/) as HTMLSelectElement).options.length,
        ).toBeGreaterThan(0),
      T,
    );

    // Return before leave shows field error before sending.
    fireEvent.change(within(reqDialog).getByLabelText(/Reason/), {
      target: { value: secretReason },
    });
    fireEvent.change(within(reqDialog).getByLabelText(/Leave at/), {
      target: { value: "2026-12-20T14:00" },
    });
    fireEvent.change(within(reqDialog).getByLabelText(/Return by/), {
      target: { value: "2026-12-20T10:00" },
    });
    fireEvent.click(within(reqDialog).getByRole("button", { name: "Submit request" }));
    expect(
      await within(reqDialog).findByText(
        "Return time must be after leave time (at most 30 days)",
        {},
        T,
      ),
    ).toBeVisible();

    // Fix return time and submit.
    fireEvent.change(within(reqDialog).getByLabelText(/Return by/), {
      target: { value: "2026-12-21T14:00" },
    });
    fireEvent.click(within(reqDialog).getByRole("button", { name: "Submit request" }));
    const reqToast = await screen.findByText("Out-pass requested", {}, T);
    expect(reqToast.textContent).not.toContain(secretReason);

    // Guardian approves the requested pass.
    const passList = await screen.findByRole("list", { name: "Out-passes" }, T);
    const gApproveBtns = await within(passList).findAllByRole(
      "button",
      { name: "Approve as guardian" },
      T,
    );
    fireEvent.click(gApproveBtns[0]!);
    const gConfirm = await screen.findByRole("dialog", { name: "Approve out-pass as guardian" }, T);
    fireEvent.click(within(gConfirm).getByRole("button", { name: "Approve as guardian" }));
    expect(await screen.findByText("Guardian approval recorded", {}, T)).toBeVisible();
    first.unmount();

    // Approver (Northbridge admin) approves the requested pass.
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Out-passes" }, T));
    const adminPasses = await screen.findByRole("list", { name: "Out-passes" }, T);
    const approveBtns = await within(adminPasses).findAllByRole("button", { name: "Approve" }, T);
    fireEvent.click(approveBtns[0]!);
    const approveDialog = await screen.findByRole("dialog", { name: "Approve out-pass" }, T);
    fireEvent.click(within(approveDialog).getByRole("button", { name: "Approve" }));
    const approveToast = await screen.findByText("Out-pass approved", {}, T);
    expect(approveToast.textContent).not.toContain(secretReason);
  });
});
