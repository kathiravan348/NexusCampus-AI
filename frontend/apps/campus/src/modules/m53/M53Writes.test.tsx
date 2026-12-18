import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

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
