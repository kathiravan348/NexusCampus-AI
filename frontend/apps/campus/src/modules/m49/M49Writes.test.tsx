import type { StaffLeaveRequest } from "@nexus/contracts";
import { mockDb, TENANT } from "@nexus/mocks";
import { getCached } from "@nexus/offline";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/people/time";
const T = { timeout: 5000 } as const;

function stripPermission(permission: string) {
  for (let i = 0; i < mockDb.roles.length; i += 1) {
    const role = mockDb.roles[i]!;
    if (role.tenantId === TENANT.riverside) {
      mockDb.roles[i] = { ...role, permissions: role.permissions.filter((p) => p !== permission) };
    }
  }
}

function staffProfileFor(userId: string): string {
  const user = mockDb.users.find((u) => u.id === userId)!;
  return mockDb.roleProfiles.find(
    (p) => p.tenantId === TENANT.riverside && p.kind === "staff" && p.personId === user.personId,
  )!.id;
}

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

const PENDING = {
  halfDay: "none" as const,
  days: 1,
  reason: "Personal schedule.",
  status: "pending" as const,
  decidedByStaffProfileId: null,
  decidedAt: null,
  decisionNote: null,
};

function makePendingLeave(id: string, staffProfileId: string, date: string): StaffLeaveRequest {
  const base = mockDb.staffLeaveRequests.find((r) => r.tenantId === TENANT.riverside)!;
  return { ...base, ...PENDING, id, staffProfileId, from: date, to: date };
}

const pendingRowsIn = (list: HTMLElement) =>
  within(list)
    .getAllByRole("listitem")
    .filter((el) => within(el).queryByText("Pending") !== null);

function openFirstPending(list: HTMLElement) {
  const row = pendingRowsIn(list)[0]!;
  fireEvent.click(within(row).getByRole("button", { name: "View details" }));
  return row;
}

function setDates(dialog: HTMLElement, from: string, to: string) {
  fireEvent.change(within(dialog).getByLabelText(/From date/), { target: { value: from } });
  fireEvent.change(within(dialog).getByLabelText(/To date/), { target: { value: to } });
}

describe("M49 writes (clock in/out and leave)", () => {
  it("lets a Riverside teacher clock in online and switches to Clock out", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    const clockBtn = await screen.findByRole("button", { name: "Clock in" });
    const eventsList = await screen.findByRole("list", { name: "Clock events" });
    expect(within(eventsList).getAllByRole("listitem")).toHaveLength(2);

    fireEvent.click(clockBtn);
    const status = await screen.findByText(/^Clocked in at /);
    expect(status.textContent).not.toMatch(/Tom|2026/);
    expect(await screen.findByRole("button", { name: "Clock out" })).toBeInTheDocument();
    await waitFor(() => expect(within(eventsList).getAllByRole("listitem")).toHaveLength(3), T);
  });

  it("queues clock-in offline and sends one event when back online", async () => {
    const teacher = persona(TENANT.riverside, "teacher");
    const db = freshDb();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as: teacher, modules: MODULES, db });
      const eventsList = await screen.findByRole("list", { name: "Clock events" });
      expect(within(eventsList).getAllByRole("listitem")).toHaveLength(2);

      setOnline(online, false);

      const clockBtn = screen.getByRole("button", { name: "Clock in" });
      expect(clockBtn).toBeEnabled();
      fireEvent.click(clockBtn);
      expect(
        await screen.findByText("Saved on this device — sends when online"),
      ).toBeInTheDocument();
      const countEvents = () =>
        mockDb.staffClockEvents.filter((e) => e.tenantId === TENANT.riverside).length;
      expect(countEvents()).toBe(2);

      setOnline(online, true);
      await waitFor(() => expect(countEvents()).toBe(3), T);
      await waitFor(() => expect(within(eventsList).getAllByRole("listitem")).toHaveLength(3), T);
    } finally {
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("validates leave form, handles 409 conflict, applies for leave and cancels it", async () => {
    const btn = (scope: HTMLElement, name: string) => within(scope).getByRole("button", { name });
    const { router } = renderApp(route, {
      as: persona(TENANT.riverside, "teacher"),
      modules: MODULES,
    });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Leave" }));
    const balances = await screen.findByRole("list", { name: "Leave balances" });
    expect(within(balances).getByText("12")).toBeInTheDocument();

    const trigger = await screen.findByRole("button", { name: "Apply for leave" });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Apply for leave" });
    const submit = () => fireEvent.click(btn(dialog, "Submit request"));

    const beforeCount = mockDb.staffLeaveRequests.length;
    submit();
    expect(await within(dialog).findByText("Choose a leave type.")).toBeInTheDocument();
    expect(within(dialog).getByText("Enter a start date.")).toBeInTheDocument();
    expect(within(dialog).getByText("Enter an end date.")).toBeInTheDocument();
    expect(mockDb.staffLeaveRequests).toHaveLength(beforeCount);

    const typeSelect = within(dialog).getByLabelText<HTMLSelectElement>(/Leave type/);
    fireEvent.change(typeSelect, { target: { value: typeSelect.options[1]!.value } });
    setDates(dialog, "2026-11-12", "2026-11-10");
    submit();
    expect(
      await within(dialog).findByText("End date cannot be before the start date."),
    ).toBeInTheDocument();
    expect(mockDb.staffLeaveRequests).toHaveLength(beforeCount);

    setDates(dialog, "2026-10-14", "2026-10-14");
    expect(within(dialog).getByLabelText(/Day span/)).toBeInTheDocument();
    submit();
    expect(
      await within(dialog).findByText("Overlaps another request or exceeds your balance"),
    ).toBeInTheDocument();

    setDates(dialog, "2026-11-10", "2026-11-11");
    expect(within(dialog).queryByLabelText(/Day span/)).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/Reason/), {
      target: { value: "Family trip." },
    });
    submit();

    expect(await screen.findByText("Leave request submitted.")).toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus(), T);
    await waitFor(() => {
      expect(within(balances).getByText("2")).toBeInTheDocument();
      expect(within(balances).getByText("10")).toBeInTheDocument();
    }, T);

    const pendingItem = openFirstPending(screen.getByRole("list", { name: "Leave requests" }));
    fireEvent.click(await within(pendingItem).findByRole("button", { name: "Cancel request" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "Cancel leave request" });
    fireEvent.click(btn(confirmDialog, "Cancel request"));
    expect(await screen.findByText("Leave request cancelled.")).toBeInTheDocument();
    await waitFor(() => expect(within(balances).getByText("12")).toBeInTheDocument(), T);
    expect(router.state.location.search).toBe("");
    expect(document.title).not.toContain("Family trip");
  });

  it("lets an admin approve and reject another person's requests, never their own", async () => {
    const admin = persona(TENANT.riverside, "admin");
    const teacher = persona(TENANT.riverside, "teacher");
    const adminStaffId = staffProfileFor(admin.userId);
    const teacherStaffId = staffProfileFor(teacher.userId);
    const balance = mockDb.leaveBalances.find(
      (b) => b.tenantId === TENANT.riverside && b.staffProfileId === teacherStaffId,
    )!;
    balance.pending = 2;
    balance.available = balance.granted - balance.taken - balance.pending;
    mockDb.staffLeaveRequests.push(
      makePendingLeave("leave-own-admin", adminStaffId, "2026-11-02"),
      makePendingLeave("leave-other-approve", teacherStaffId, "2026-11-04"),
      makePendingLeave("leave-other-reject", teacherStaffId, "2026-11-06"),
    );

    renderApp(route, { as: admin, modules: MODULES });
    expect(await screen.findByRole("button", { name: "Clock in" })).toBeInTheDocument();

    // Own pending request -> Cancel shown, no Approve / Reject
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Leave" }));
    const ownList = await screen.findByRole("list", { name: "Leave requests" });
    fireEvent.click(within(ownList).getByRole("button", { name: "View details" }));
    expect(
      await within(ownList).findByRole("button", { name: "Cancel request" }),
    ).toBeInTheDocument();
    expect(within(ownList).queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(within(ownList).queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();

    // Pick teacher -> Clock control and Apply hidden, Approve and Reject available
    const picker = await screen.findByLabelText<HTMLSelectElement>("Staff member");
    await waitFor(() => expect(picker.options.length).toBeGreaterThan(1), T);
    fireEvent.change(picker, { target: { value: teacherStaffId } });
    expect(screen.queryByRole("button", { name: "Apply for leave" })).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Attendance" }));
    expect(screen.queryByRole("button", { name: /Clock (in|out)/ })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Leave" }));
    const otherList = await screen.findByRole("list", { name: "Leave requests" });
    await waitFor(() => expect(pendingRowsIn(otherList)).toHaveLength(2), T);

    openFirstPending(otherList);
    fireEvent.click(await within(otherList).findByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Leave request approved.")).toBeInTheDocument();
    await waitFor(() => expect(pendingRowsIn(otherList)).toHaveLength(1), T);

    // Reject remaining pending request (empty note -> field error)
    openFirstPending(otherList);
    fireEvent.click(await within(otherList).findByRole("button", { name: "Reject" }));
    const rejectDialog = await screen.findByRole("dialog", { name: "Reject leave request" });
    fireEvent.click(within(rejectDialog).getByRole("button", { name: "Reject request" }));
    expect(
      await within(rejectDialog).findByText("Enter a note before rejecting."),
    ).toBeInTheDocument();
    fireEvent.change(within(rejectDialog).getByLabelText(/Decision note/), {
      target: { value: "Exam week needs full cover." },
    });
    fireEvent.click(within(rejectDialog).getByRole("button", { name: "Reject request" }));
    expect(await screen.findByText("Leave request rejected.")).toBeInTheDocument();
    await waitFor(() => expect(pendingRowsIn(otherList)).toHaveLength(0), T);
  });

  it("hides write controls without permissions and disables leave controls offline", async () => {
    const teacher = persona(TENANT.riverside, "teacher");
    const teacherStaffId = staffProfileFor(teacher.userId);
    mockDb.staffLeaveRequests.push(
      makePendingLeave("leave-offline-test", teacherStaffId, "2026-11-18"),
    );

    const db = freshDb();
    const initial = renderApp(route, { as: teacher, modules: MODULES, db });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Leave" }));
    const list = await screen.findByRole("list", { name: "Leave requests" });
    openFirstPending(list);
    expect(await within(list).findByRole("button", { name: "Cancel request" })).toBeEnabled();
    await waitFor(async () => {
      const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
        db,
        { tenantId: teacher.tenantId, userId: teacher.userId },
        PERSIST_CACHE_KEY,
      );
      const keys = cached?.data.clientState.queries.map((q) => JSON.stringify(q.queryKey)) ?? [];
      expect(keys.some((k) => k.includes("leave-offline-test"))).toBe(true);
    }, T);
    initial.unmount();

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => window.dispatchEvent(new Event("offline")));
      const offlineView = renderApp(route, { as: teacher, modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Leave" }));
      expect(await screen.findByRole("button", { name: "Apply for leave" })).toBeDisabled();
      expect(screen.getByText("Connect to make changes")).toBeInTheDocument();
      const cachedList = await screen.findByRole("list", { name: "Leave requests" });
      openFirstPending(cachedList);
      const cancelBtn = await within(cachedList).findByRole("button", { name: "Cancel request" });
      expect(cancelBtn).toBeDisabled();
      offlineView.unmount();
    } finally {
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }

    stripPermission("m49.attendance.clock");
    stripPermission("m49.leave.approve");
    const adminView = renderApp(route, {
      as: persona(TENANT.riverside, "admin"),
      modules: MODULES,
    });
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Clock (in|out)/ })).not.toBeInTheDocument();
    const picker = await screen.findByLabelText<HTMLSelectElement>("Staff member");
    await waitFor(() => expect(picker.options.length).toBeGreaterThan(1), T);
    fireEvent.change(picker, { target: { value: teacherStaffId } });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Leave" }));
    const row = openFirstPending(await screen.findByRole("list", { name: "Leave requests" }));
    expect(await within(row).findByText("Request details")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
    adminView.unmount();

    stripPermission("m49.leave.request");
    renderApp(route, { as: teacher, modules: MODULES });
    expect(await screen.findByRole("tab", { name: "Attendance" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply for leave" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Leave" })).not.toBeInTheDocument();
  });
});
