import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/hostel";
const title = "Hostel & boarding";
const T = { timeout: 5000 } as const;

const M53_PATHS = [
  "/hostel-blocks",
  "/hostel-rooms",
  "/bed-allocations",
  "/roll-calls",
  "/out-passes",
  "/mess-subscriptions",
  "/allocation-suggestions",
] as const;

function requested(calls: readonly (readonly unknown[])[], path: string): boolean {
  return calls.some(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return url.includes(path);
  });
}

afterEach(() => {
  resetMockDb();
});

describe("HostelPage (M53)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M53")?.load();
  }, 20_000);

  it("shows all six tabs for Riverside admin, inactive block with switch on, night roll call correction, out-pass reasons only when opened, and AI suggestions without decide controls", async () => {
    // Mark Alder House inactive so Riverside admin can verify the manager "Include inactive" switch.
    const alder = mockDb.hostelBlocks.find(
      (b) => b.tenantId === TENANT.riverside && b.name === "Alder House",
    )!;
    alder.active = false;
    // Mark one Riverside out-pass overdue to verify both Overdue and Returned statuses on Riverside.
    const rvApproved = mockDb.outPasses.find(
      (p) => p.tenantId === TENANT.riverside && p.status === "approved",
    )!;
    rvApproved.status = "overdue";
    rvApproved.leftAt = "2026-12-19T09:05:00Z";

    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
    for (const tab of [
      "Blocks & rooms",
      "Allocations",
      "Roll calls",
      "Out-passes",
      "Mess",
      "Allocation suggestions",
    ]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }

    // Blocks & rooms: only active blocks by default; choosing Willow House loads its rooms.
    const blockList = await screen.findByRole("list", { name: "Blocks & rooms" }, T);
    expect(await within(blockList).findByText("Willow House", {}, T)).toBeVisible();
    expect(within(blockList).queryByText("Alder House")).not.toBeInTheDocument();

    const willowCard = within(blockList).getByText("Willow House").closest("li")!;
    fireEvent.click(within(willowCard).getByRole("button", { name: "Show rooms" }));
    const roomsList = await within(willowCard).findByRole("list", { name: "Rooms" }, T);
    expect(await within(roomsList).findByText("Room G01", {}, T)).toBeVisible();
    expect(within(roomsList).getByText("Accessible")).toBeVisible();

    // Toggle "Include inactive" switch on: Alder House appears with Inactive badge.
    fireEvent.click(screen.getByRole("switch", { name: "Include inactive" }));
    const alderHeading = await screen.findByText("Alder House", {}, T);
    expect(alderHeading).toBeVisible();
    expect(within(alderHeading.closest("li")!).getByText("Inactive")).toBeVisible();

    // Allocations: ended reason is hidden until row is opened.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Allocations" }));
    const allocList = await screen.findByRole("list", { name: "Allocations" }, T);
    expect(await within(allocList).findByText("Ended", {}, T)).toBeVisible();
    expect(allocList).not.toHaveTextContent("Moved to day attendance");
    fireEvent.click(within(allocList).getByRole("button", { name: "Show ended reason" }));
    expect(within(allocList).getByText(/Moved to day attendance/)).toBeVisible();

    // Roll calls: opening night roll call lists the absence and its later Correction mark.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Roll calls" }));
    const rollList = await screen.findByRole("list", { name: "Roll calls" }, T);
    const nightBadge = await within(rollList).findByText("Night", {}, T);
    const nightCard = nightBadge.closest("li")!;
    fireEvent.click(within(nightCard).getByRole("button", { name: "Show marks" }));
    const marksList = await within(nightCard).findByRole("list", { name: "Marks" }, T);
    expect(await within(marksList).findByText("Absent", {}, T)).toBeVisible();
    expect(within(marksList).getByText("Present")).toBeVisible();
    expect(within(marksList).getByText("Correction")).toBeVisible();

    // Out-passes: Overdue and Returned show; reason is NOT rendered before opening a row.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Out-passes" }));
    const passList = await screen.findByRole("list", { name: "Out-passes" }, T);
    expect(await within(passList).findByText("Overdue", {}, T)).toBeVisible();
    expect(within(passList).getByText("Returned")).toBeVisible();
    expect(passList).not.toHaveTextContent("Family weekend");
    expect(passList).not.toHaveTextContent("Family visit");
    const overdueCard = within(passList).getByText("Overdue").closest("li")!;
    fireEvent.click(within(overdueCard).getByRole("button", { name: "Show details" }));
    expect(within(overdueCard).getByText(/Family weekend/)).toBeVisible();

    // Mess: shows meal services and diet tags.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Mess" }));
    const messList = await screen.findByRole("list", { name: "Mess" }, T);
    expect(await within(messList).findByText("Vegan", {}, T)).toBeVisible();
    expect(within(messList).getAllByText("Dinner").length).toBeGreaterThan(0);

    // Allocation suggestions: AI label, proposals, reasons, decision badge, NO write controls.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Allocation suggestions" }));
    const sugList = await screen.findByRole("list", { name: "Allocation suggestions" }, T);
    expect(
      await within(sugList).findAllByText("AI suggestion — a person decides", {}, T),
    ).toHaveLength(2);
    expect(
      within(sugList).getByText("The accessible room matches the stated ground-floor preference."),
    ).toBeVisible();
    expect(within(sugList).getByText("Pending")).toBeVisible();
    expect(within(sugList).getByText("Accepted")).toBeVisible();
    expect(
      screen.queryByRole("button", {
        name: /accept|edit|reject|save|create|delete|send|start|end|record|approve|request/i,
      }),
    ).not.toBeInTheDocument();
  });

  it("shows a Riverside learner their own allocation, out-passes and mess only and requests no roll-calls or allocation-suggestions", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "learner"), modules: MODULES });
      for (const tab of ["Blocks & rooms", "Allocations", "Out-passes", "Mess"]) {
        expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
      }
      expect(screen.queryByRole("tab", { name: "Roll calls" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Allocation suggestions" })).not.toBeInTheDocument();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Allocations" }));
      const allocList = await screen.findByRole("list", { name: "Allocations" }, T);
      expect(within(allocList).getAllByRole("listitem")).toHaveLength(1);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Out-passes" }));
      const passList = await screen.findByRole("list", { name: "Out-passes" }, T);
      expect(within(passList).getAllByRole("listitem")).toHaveLength(1);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Mess" }));
      const messList = await screen.findByRole("list", { name: "Mess" }, T);
      expect(within(messList).getAllByRole("listitem")).toHaveLength(1);

      expect(requested(fetch.mock.calls, "/roll-calls")).toBe(false);
      expect(requested(fetch.mock.calls, "/allocation-suggestions")).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("shows a Riverside guardian only Out-passes and Mess for their children without requesting hostel-blocks or staff tabs", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
      for (const tab of ["Out-passes", "Mess"]) {
        expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
      }
      expect(screen.queryByRole("tab", { name: "Blocks & rooms" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Allocations" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Roll calls" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Allocation suggestions" })).not.toBeInTheDocument();

      const passList = await screen.findByRole("list", { name: "Out-passes" }, T);
      // Riverside guardian is linked to Oliver and Mia (2 of 3 learners), not Leo.
      expect(within(passList).getAllByRole("listitem")).toHaveLength(2);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Mess" }));
      const messList = await screen.findByRole("list", { name: "Mess" }, T);
      expect(within(messList).getAllByRole("listitem")).toHaveLength(2);

      expect(requested(fetch.mock.calls, "/hostel-blocks")).toBe(false);
      expect(requested(fetch.mock.calls, "/hostel-rooms")).toBe(false);
      expect(requested(fetch.mock.calls, "/bed-allocations")).toBe(false);
      expect(requested(fetch.mock.calls, "/roll-calls")).toBe(false);
      expect(requested(fetch.mock.calls, "/allocation-suggestions")).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("requests only /hostel-blocks on open, and other paths only after their tab or a row is opened", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
      await screen.findByText("Willow House", {}, T);
      expect(requested(fetch.mock.calls, "/hostel-blocks")).toBe(true);
      expect(requested(fetch.mock.calls, "/hostel-rooms")).toBe(false);
      expect(requested(fetch.mock.calls, "/bed-allocations")).toBe(false);
      expect(requested(fetch.mock.calls, "/roll-calls")).toBe(false);
      expect(requested(fetch.mock.calls, "/out-passes")).toBe(false);
      expect(requested(fetch.mock.calls, "/mess-subscriptions")).toBe(false);
      expect(requested(fetch.mock.calls, "/allocation-suggestions")).toBe(false);

      const willowCard = screen.getByText("Willow House").closest("li")!;
      fireEvent.click(within(willowCard).getByRole("button", { name: "Show rooms" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/hostel-rooms")).toBe(true), T);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Roll calls" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/roll-calls")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/marks")).toBe(false);

      const rollList = await screen.findByRole("list", { name: "Roll calls" }, T);
      const showMarksButtons = await within(rollList).findAllByRole(
        "button",
        { name: "Show marks" },
        T,
      );
      fireEvent.click(showMarksButtons[0]!);
      await waitFor(() => expect(requested(fetch.mock.calls, "/marks")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/out-passes")).toBe(false);
      expect(requested(fetch.mock.calls, "/mess-subscriptions")).toBe(false);
      expect(requested(fetch.mock.calls, "/allocation-suggestions")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Out-passes" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/out-passes")).toBe(true), T);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Mess" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/mess-subscriptions")).toBe(true), T);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Allocation suggestions" }));
      await waitFor(
        () => expect(requested(fetch.mock.calls, "/allocation-suggestions")).toBe(true),
        T,
      );
    } finally {
      fetch.mockRestore();
    }
  });

  it("gives a role without any M53 permission no menu entry, No access on the route and requests no M53 path", async () => {
    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.riverside, "teacher"))!;
    teacherRole.permissions = teacherRole.permissions.filter((p) => !p.startsWith("m53."));
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
      for (const path of M53_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });
});
