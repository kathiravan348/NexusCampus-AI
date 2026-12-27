import { mockDb, TENANT } from "@nexus/mocks";
import { getCached } from "@nexus/offline";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/people/time";

const tomsProfile = () =>
  mockDb.staffAttendanceDays.find((row) => row.tenantId === TENANT.riverside)!.staffProfileId;

describe("StaffTimePage (M49)", () => {
  it("shows a Riverside teacher their shift, attendance, clock events, balances and requests without a picker", async () => {
    const { router } = renderApp(route, {
      as: persona(TENANT.riverside, "teacher"),
      modules: MODULES,
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: "Staff attendance & leave" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(
      "Demo data. Nothing on this screen is real.",
    );
    expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
    expect(screen.queryByLabelText("Staff member")).not.toBeInTheDocument();

    // Current shift
    expect(await screen.findByText("Day shift")).toBeInTheDocument();
    expect(screen.getByText(/09:00–18:00 · Break: 60 min/)).toBeInTheDocument();
    expect(
      screen.getByText("Days: Monday, Tuesday, Wednesday, Thursday, Friday"),
    ).toBeInTheDocument();

    // Attendance days
    const daysList = await screen.findByRole("list", { name: "Daily attendance" });
    expect(within(daysList).getAllByRole("listitem")).toHaveLength(1);
    expect(within(daysList).getByText("Present")).toBeInTheDocument();
    expect(within(daysList).getByText("Worked: 8 h")).toBeInTheDocument();

    // Clock events
    const eventsList = await screen.findByRole("list", { name: "Clock events" });
    expect(within(eventsList).getAllByRole("listitem")).toHaveLength(2);
    expect(within(eventsList).getByText("Clock in")).toBeInTheDocument();
    expect(within(eventsList).getByText("Clock out")).toBeInTheDocument();
    expect(within(eventsList).getAllByText("App")).toHaveLength(2);
    expect(within(eventsList).getAllByText("Inside geofence")).toHaveLength(2);

    // Leave tab
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Leave" }));
    const balances = await screen.findByRole("list", { name: "Leave balances" });
    expect(within(balances).getByText("Annual leave")).toBeInTheDocument();
    expect(within(balances).getByText("12.5")).toBeInTheDocument();
    expect(within(balances).getByText("12")).toBeInTheDocument();

    const requests = await screen.findByRole("list", { name: "Leave requests" });
    expect(within(requests).getByText("Approved")).toBeInTheDocument();
    expect(within(requests).getByText(/0\.5 days/)).toBeInTheDocument();
    expect(within(requests).getByText(/^Decided by .+ on /)).toBeInTheDocument();
    expect(screen.queryByText(/Planned time off\./)).not.toBeInTheDocument();

    // Opening detail reveals returned reason
    fireEvent.click(within(requests).getByRole("button", { name: "View details" }));
    expect(await screen.findByText("Reason: Planned time off.")).toBeInTheDocument();

    // V-7: no personal data or selected ID in URL or document title
    expect(router.state.location.pathname).toBe(route);
    expect(router.state.location.search).toBe("");
    expect(document.title).not.toContain("Planned time off");
    expect(document.title).not.toContain("Annual leave");
  });

  it("lets a Riverside admin pick another staff member and keeps selection out of the URL", async () => {
    const { router } = renderApp(route, {
      as: persona(TENANT.riverside, "admin"),
      modules: MODULES,
    });

    const picker = await screen.findByLabelText<HTMLSelectElement>("Staff member");
    expect(picker.value).toBe("");
    expect(await screen.findByText("No attendance yet")).toBeInTheDocument();

    await waitFor(
      () => {
        expect(picker.options.length).toBeGreaterThan(1);
      },
      { timeout: 5000 },
    );

    expect(within(picker).getByRole("option", { name: "Thomas Walsh" })).toBeInTheDocument();
    fireEvent.change(picker, { target: { value: tomsProfile() } });

    expect(await screen.findByText("Day shift")).toBeInTheDocument();
    const daysList = await screen.findByRole("list", { name: "Daily attendance" });
    expect(within(daysList).getByText("Present")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Leave" }));
    const requests = await screen.findByRole("list", { name: "Leave requests" });
    expect(within(requests).getByText("Annual leave")).toBeInTheDocument();
    fireEvent.click(within(requests).getByRole("button", { name: "View details" }));
    expect(await screen.findByText("Reason: Planned time off.")).toBeInTheDocument();

    expect(router.state.location.pathname).toBe(route);
    expect(router.state.location.search).toBe("");
  });

  it("shows an approver without m49.policy.manage only the picked staff member's leave, never their own attendance", async () => {
    for (let i = 0; i < mockDb.roles.length; i += 1) {
      const role = mockDb.roles[i]!;
      if (role.tenantId === TENANT.riverside) {
        mockDb.roles[i] = {
          ...role,
          permissions: role.permissions.filter((p) => p !== "m49.policy.manage"),
        };
      }
    }

    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    const picker = await screen.findByLabelText<HTMLSelectElement>("Staff member");
    expect(await screen.findByRole("tab", { name: "Attendance" })).toBeInTheDocument();
    await waitFor(
      () => {
        expect(picker.options.length).toBeGreaterThan(1);
      },
      { timeout: 5000 },
    );
    fireEvent.change(picker, { target: { value: tomsProfile() } });

    const requests = await screen.findByRole("list", { name: "Leave requests" });
    expect(within(requests).getByText("Annual leave")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Attendance" })).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Daily attendance" })).not.toBeInTheDocument();

    fireEvent.change(picker, { target: { value: "" } });
    expect(await screen.findByRole("tab", { name: "Attendance" })).toBeInTheDocument();
  });

  it("hides M49 from Riverside guardian and learner in the menu and blocks the route", async () => {
    for (const role of ["guardian", "learner"] as const) {
      const user = persona(TENANT.riverside, role);
      const home = renderApp("/", { as: user, modules: MODULES });
      const nav = await screen.findByRole("navigation", { name: "Main navigation" });
      expect(
        within(nav).queryByRole("link", { name: "Staff attendance & leave" }),
      ).not.toBeInTheDocument();
      home.unmount();

      const blocked = renderApp(route, { as: user, modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
      blocked.unmount();
    }
  });

  it("hides the Leave tab for a role without m49.leave.request", async () => {
    for (let i = 0; i < mockDb.roles.length; i += 1) {
      const role = mockDb.roles[i]!;
      if (role.tenantId === TENANT.riverside) {
        mockDb.roles[i] = {
          ...role,
          permissions: role.permissions.filter((p) => p !== "m49.leave.request"),
        };
      }
    }

    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    expect(await screen.findByRole("tab", { name: "Attendance" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Leave" })).not.toBeInTheDocument();
  });

  it("shows empty states for a tenant with no M49 rows", async () => {
    const drop = <T extends { readonly tenantId: string }>(rows: T[]) => {
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (rows[i]!.tenantId === TENANT.riverside) rows.splice(i, 1);
      }
    };
    drop(mockDb.shifts);
    drop(mockDb.shiftAssignments);
    drop(mockDb.staffAttendanceDays);
    drop(mockDb.staffClockEvents);
    drop(mockDb.leaveBalances);
    drop(mockDb.staffLeaveRequests);

    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    expect(await screen.findByText("No shift assigned")).toBeInTheDocument();
    expect(screen.getByText("No attendance yet")).toBeInTheDocument();
    expect(screen.getByText("No clock events yet")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Leave" }));
    expect(await screen.findByText("No leave balances yet")).toBeInTheDocument();
    expect(screen.getByText("No leave requests yet")).toBeInTheDocument();
  });

  it("keeps cached attendance offline with Last synced and shows Connect to load more for uncached tabs", async () => {
    const teacher = persona(TENANT.riverside, "teacher");
    const db = freshDb();
    const initial = renderApp(route, { as: teacher, modules: MODULES, db });
    expect(await screen.findByText("Day shift")).toBeInTheDocument();
    expect(await screen.findByText("Worked: 8 h")).toBeInTheDocument();

    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: teacher.tenantId, userId: teacher.userId },
          PERSIST_CACHE_KEY,
        );
        expect(
          cached?.data.clientState.queries.some((q) =>
            JSON.stringify(q.queryKey).includes("staff-attendance-days"),
          ),
        ).toBe(true);
      },
      { timeout: 5000 },
    );
    initial.unmount();

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      renderApp(route, { as: teacher, modules: MODULES, db });
      expect(await screen.findByText("Day shift")).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Leave" }));
      expect(await screen.findAllByText("Connect to load more")).not.toHaveLength(0);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });

  it("asks only for the records of the person on the screen, the newest first, a page at a time", async () => {
    const day = mockDb.staffAttendanceDays.find((row) => row.tenantId === TENANT.riverside)!;
    for (let i = 1; i <= 30; i += 1) {
      const date = `2026-10-${String(i).padStart(2, "0")}`;
      mockDb.staffAttendanceDays.push({ ...day, date });
    }
    const fetched = vi.spyOn(globalThis, "fetch");
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    const picker = await screen.findByLabelText<HTMLSelectElement>("Staff member");
    await waitFor(() => expect(picker.options.length).toBeGreaterThan(1), { timeout: 5000 });
    fireEvent.change(picker, { target: { value: tomsProfile() } });

    const list = await screen.findByRole("list", { name: "Daily attendance" });
    const days = within(list).getAllByRole("heading", { level: 3 });
    expect(days).toHaveLength(25);
    const shown = days.map((heading) => Date.parse(heading.textContent!));
    expect(shown).toEqual([...shown].sort((a, b) => b - a));
    fireEvent.click(screen.getByRole("button", { name: /next/i }));
    await waitFor(() => expect(within(list).getAllByRole("heading", { level: 3 })).toHaveLength(6));

    const asked = fetched.mock.calls
      .map(([request]) => (request instanceof Request ? request.url : String(request)))
      .filter((url) => /staff-(attendance-days|clock-events|leave-requests)/.test(url));
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((url) => url.includes("staffProfileId="))).toBe(true);
    fetched.mockRestore();
  });
});
