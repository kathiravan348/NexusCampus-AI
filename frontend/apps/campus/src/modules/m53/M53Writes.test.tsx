import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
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

describe("M53 writes (Hostel & boarding)", () => {
  it("lets a Northbridge admin manage blocks, rooms, allocations, mess subscriptions and pending suggestions, and disables L1 writes offline", async () => {
    const nbBlock = mockDb.hostelBlocks.find((b) => b.tenantId === TENANT.northbridge)!;
    const nbRoom = mockDb.hostelRooms.find(
      (r) => r.tenantId === TENANT.northbridge && r.blockId === nbBlock.id,
    )!;
    const nbLearners = mockDb.learners.filter((l) => l.tenantId === TENANT.northbridge);
    const allocatedIds = new Set(
      mockDb.bedAllocations
        .filter((a) => a.tenantId === TENANT.northbridge && a.status === "active")
        .map((a) => a.learnerId),
    );
    const freeLearner = nbLearners.find((l) => !allocatedIds.has(l.id))!;
    const freePerson = mockDb.people.find((p) => p.id === freeLearner.personId)!;
    const freeLearnerName = freePerson.preferredName ?? freePerson.legalName;

    // Ensure a pending suggestion exists in Northbridge.
    mockDb.allocationSuggestions.push({
      id: "as-nb-pending-test",
      tenantId: TENANT.northbridge,
      blockId: nbBlock.id,
      aiGenerated: true,
      proposals: [{ learnerId: freeLearner.id, roomId: nbRoom.id, bedNumber: 1 }],
      reasons: ["Same year group preference."],
      decision: "pending",
      decidedByStaffProfileId: null,
      decidedAt: null,
      createdAt: "2026-12-17T08:00:00Z",
    });

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      const blockList = await screen.findByRole("list", { name: "Blocks & rooms" }, T);

      // Add block.
      fireEvent.click(screen.getByRole("button", { name: "Add block" }));
      const blockDialog = await screen.findByRole("dialog", { name: "Add hostel block" }, T);
      fireEvent.change(within(blockDialog).getByLabelText(/Block name/), {
        target: { value: "Cedar House" },
      });
      fireEvent.click(within(blockDialog).getByRole("button", { name: "Save block" }));
      const blockToast = await screen.findByText("Block added", {}, T);
      expect(blockToast.textContent).not.toContain("Cedar House");

      const cedarHeading = await within(blockList).findByText("Cedar House", {}, T);
      const cedarCard = cedarHeading.closest("li")!;
      fireEvent.click(within(cedarCard).getByRole("button", { name: "Show rooms" }));

      // Add room, then duplicate room number -> 409 message without room number.
      fireEvent.click(await within(cedarCard).findByRole("button", { name: "Add room" }, T));
      const roomDialog = await screen.findByRole("dialog", { name: "Add hostel room" }, T);
      fireEvent.change(within(roomDialog).getByLabelText(/Room number/), {
        target: { value: "C99" },
      });
      fireEvent.click(within(roomDialog).getByRole("button", { name: "Save room" }));
      const roomToast = await screen.findByText("Room added", {}, T);
      expect(roomToast.textContent).not.toContain("C99");
      expect(await within(cedarCard).findByText("Room C99", {}, T)).toBeVisible();

      fireEvent.click(within(cedarCard).getByRole("button", { name: "Add room" }));
      const dupDialog = await screen.findByRole("dialog", { name: "Add hostel room" }, T);
      fireEvent.change(within(dupDialog).getByLabelText(/Room number/), {
        target: { value: "C99" },
      });
      fireEvent.click(within(dupDialog).getByRole("button", { name: "Save room" }));
      expect(
        await within(dupDialog).findByText(
          "Room number already in use or a bed is still allocated",
          {},
          T,
        ),
      ).toBeVisible();
      fireEvent.click(within(dupDialog).getByRole("button", { name: "Cancel" }));

      // Offline disables Add block with "Needs a connection".
      setOnline(online, false);
      expect(screen.getByRole("button", { name: "Add block" })).toBeDisabled();
      expect(screen.getByText("Needs a connection")).toBeVisible();
      setOnline(online, true);

      // Allocations: allocate bed to free learner, duplicate fails with 409, then end it.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Allocations" }));
      await screen.findByRole("list", { name: "Allocations" }, T);
      fireEvent.click(screen.getByRole("button", { name: "Allocate bed" }));
      const allocDialog = await screen.findByRole("dialog", { name: "Allocate bed" }, T);
      const cedarRoom = mockDb.hostelRooms.find(
        (r) => r.tenantId === TENANT.northbridge && r.number === "C99",
      )!;
      await waitFor(() => {
        const roomSelect = within(allocDialog).getByLabelText(/Room/) as HTMLSelectElement;
        const learnerSelect = within(allocDialog).getByLabelText(/Learner/) as HTMLSelectElement;
        expect([...roomSelect.options].some((o) => o.value === cedarRoom.id)).toBe(true);
        expect([...learnerSelect.options].some((o) => o.value === freeLearner.id)).toBe(true);
      }, T);
      fireEvent.change(within(allocDialog).getByLabelText(/Room/), {
        target: { value: cedarRoom.id },
      });
      fireEvent.change(within(allocDialog).getByLabelText(/Learner/), {
        target: { value: freeLearner.id },
      });
      fireEvent.click(within(allocDialog).getByRole("button", { name: "Save allocation" }));
      const allocToast = await screen.findByText("Bed allocated", {}, T);
      expect(allocToast.textContent).not.toContain(freeLearnerName);
      expect(allocToast.textContent).not.toContain("C99");

      // Duplicate allocation -> 409.
      fireEvent.click(screen.getByRole("button", { name: "Allocate bed" }));
      const dupAlloc = await screen.findByRole("dialog", { name: "Allocate bed" }, T);
      await waitFor(
        () =>
          expect(
            (within(dupAlloc).getByLabelText(/Learner/) as HTMLSelectElement).options.length,
          ).toBeGreaterThan(0),
        T,
      );
      fireEvent.change(within(dupAlloc).getByLabelText(/Room/), {
        target: { value: cedarRoom.id },
      });
      fireEvent.change(within(dupAlloc).getByLabelText(/Learner/), {
        target: { value: freeLearner.id },
      });
      fireEvent.click(within(dupAlloc).getByRole("button", { name: "Save allocation" }));
      expect(
        await within(dupAlloc).findByText("Bed or learner already allocated", {}, T),
      ).toBeVisible();
      fireEvent.click(within(dupAlloc).getByRole("button", { name: "Cancel" }));

      // Mess tab: add subscription for the newly allocated learner in Cedar House.
      const cedarBlock = mockDb.hostelBlocks.find(
        (b) => b.tenantId === TENANT.northbridge && b.name === "Cedar House",
      )!;
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Mess" }));
      await screen.findByRole("list", { name: "Mess" }, T);
      fireEvent.click(screen.getByRole("button", { name: "Add subscription" }));
      const messDialog = await screen.findByRole("dialog", { name: "Add mess subscription" }, T);
      await waitFor(() => {
        const learnerSelect = within(messDialog).getByLabelText(/Learner/) as HTMLSelectElement;
        const blockSelect = within(messDialog).getByLabelText(/Block/) as HTMLSelectElement;
        expect([...learnerSelect.options].some((o) => o.value === freeLearner.id)).toBe(true);
        expect([...blockSelect.options].some((o) => o.value === cedarBlock.id)).toBe(true);
      }, T);
      fireEvent.change(within(messDialog).getByLabelText(/Learner/), {
        target: { value: freeLearner.id },
      });
      fireEvent.change(within(messDialog).getByLabelText(/Block/), {
        target: { value: cedarBlock.id },
      });
      fireEvent.click(within(messDialog).getByRole("button", { name: "Save subscription" }));
      const messToast = await screen.findByText("Mess subscription added", {}, T);
      expect(messToast.textContent).not.toContain(freeLearnerName);

      // End the allocation.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Allocations" }));
      const allocList = await screen.findByRole("list", { name: "Allocations" }, T);
      const allocCard = (await within(allocList).findByText(freeLearnerName, {}, T)).closest("li")!;
      fireEvent.click(within(allocCard).getByRole("button", { name: "End" }));
      const endDialog = await screen.findByRole("dialog", { name: "End bed allocation" }, T);
      fireEvent.change(within(endDialog).getByLabelText(/Reason for ending/), {
        target: { value: "Term finished" },
      });
      fireEvent.click(within(endDialog).getByRole("button", { name: "End allocation" }));
      const endToast = await screen.findByText("Allocation ended", {}, T);
      expect(endToast.textContent).not.toContain("Term finished");
      expect(endToast.textContent).not.toContain(freeLearnerName);

      // Suggestions tab: decide pending suggestion; decided suggestion shows no controls.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Allocation suggestions" }));
      const sugList = await screen.findByRole("list", { name: "Allocation suggestions" }, T);
      const acceptBtn = await within(sugList).findByRole("button", { name: "Accept" }, T);
      fireEvent.click(acceptBtn);
      expect(
        await screen.findByText(
          "Suggestion accepted — allocate beds in the Allocations tab",
          {},
          T,
        ),
      ).toBeVisible();
      await waitFor(
        () =>
          expect(within(sugList).queryByRole("button", { name: "Accept" })).not.toBeInTheDocument(),
        T,
      );
    } finally {
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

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

  it("shows read screens with no write controls to a viewer holding m53.hostel.read only", async () => {
    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.northbridge, "teacher"))!;
    teacherRole.permissions = [
      ...teacherRole.permissions.filter((p) => !p.startsWith("m53.")),
      "m53.hostel.read",
    ];
    renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
    await screen.findByRole("list", { name: "Blocks & rooms" }, T);
    expect(
      screen.queryByRole("button", {
        name: /add block|add room|edit|allocate bed|end|start roll call|mark|request out-pass|approve|reject|add subscription|accept/i,
      }),
    ).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Allocations" }));
    await screen.findByRole("heading", { name: "Allocations", level: 2 }, T);
    expect(screen.queryByRole("button", { name: /allocate bed|end/i })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Out-passes" }));
    await screen.findByRole("heading", { name: "Out-passes", level: 2 }, T);
    expect(
      screen.queryByRole("button", { name: /request out-pass|approve|reject/i }),
    ).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Mess" }));
    await screen.findByRole("heading", { name: "Mess", level: 2 }, T);
    expect(
      screen.queryByRole("button", { name: /add subscription|edit/i }),
    ).not.toBeInTheDocument();
  });
});
