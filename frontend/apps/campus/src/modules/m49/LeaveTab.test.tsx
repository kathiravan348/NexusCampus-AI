import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";
import { leaveDaysLeft } from "./LeaveTab";

const route = "/people/time";

/** The staff list holds everyone; only one of them has asked for leave. */
const staffWithLeave = (tenantId: string) =>
  mockDb.staffLeaveRequests.find((row) => row.tenantId === tenantId)!.staffProfileId;

describe("LeaveTab (M49)", () => {
  it("computes left balance as granted + carried - taken - pending and displays it", async () => {
    expect(leaveDaysLeft({ granted: 12.5, carriedForward: 2, taken: 3.5, pending: 1 })).toBe(10);

    const row = mockDb.leaveBalances.find((b) => b.tenantId === TENANT.riverside)!;
    Object.assign(row, {
      granted: 12.5,
      carriedForward: 2,
      taken: 3.5,
      pending: 1,
      available: 10,
    });

    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Leave" }));

    const balances = await screen.findByRole("list", { name: "Leave balances" });
    expect(within(balances).getByText("12.5")).toBeInTheDocument();
    expect(within(balances).getByText("2")).toBeInTheDocument();
    expect(within(balances).getByText("3.5")).toBeInTheDocument();
    expect(within(balances).getByText("1")).toBeInTheDocument();
    expect(within(balances).getByText("10")).toBeInTheDocument();
  });

  it("hides reason in detail when the API redacts it for a viewer without m49.leave.approve", async () => {
    for (let i = 0; i < mockDb.roles.length; i += 1) {
      const role = mockDb.roles[i]!;
      if (role.tenantId === TENANT.riverside) {
        mockDb.roles[i] = {
          ...role,
          permissions: role.permissions.filter((p) => p !== "m49.leave.approve"),
        };
      }
    }

    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    const picker = await screen.findByLabelText<HTMLSelectElement>("Staff member");
    await waitFor(
      () => {
        expect(picker.options.length).toBeGreaterThan(1);
      },
      { timeout: 5000 },
    );
    fireEvent.change(picker, { target: { value: staffWithLeave(TENANT.riverside) } });

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Leave" }));
    const requests = await screen.findByRole("list", { name: "Leave requests" });
    fireEvent.click(within(requests).getByRole("button", { name: "View details" }));

    expect(await screen.findByText("Request details")).toBeInTheDocument();
    expect(screen.getByText("Day span: First half")).toBeInTheDocument();
    expect(screen.queryByText(/Reason:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Planned time off\./)).not.toBeInTheDocument();
  });

  it("shows supporting document file name and decisionNote only in detail, never sha256", async () => {
    const harmony = renderApp(route, { as: persona(TENANT.harmony, "admin"), modules: MODULES });
    const picker = await screen.findByLabelText<HTMLSelectElement>("Staff member");
    await waitFor(
      () => {
        expect(picker.options.length).toBeGreaterThan(1);
      },
      { timeout: 5000 },
    );
    fireEvent.change(picker, { target: { value: staffWithLeave(TENANT.harmony) } });

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Leave" }));
    const requests = await screen.findByRole("list", { name: "Leave requests" });
    expect(screen.queryByText(/demo-supporting-document\.pdf/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Personal appointment\./)).not.toBeInTheDocument();

    fireEvent.click(within(requests).getByRole("button", { name: "View details" }));
    expect(await screen.findByText("Reason: Personal appointment.")).toBeInTheDocument();
    expect(
      screen.getByText("Supporting document: demo-supporting-document.pdf"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/bf69c649/)).not.toBeInTheDocument();
    harmony.unmount();

    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    const nbPicker = await screen.findByLabelText<HTMLSelectElement>("Staff member");
    await waitFor(
      () => {
        expect(nbPicker.options.length).toBeGreaterThan(1);
      },
      { timeout: 5000 },
    );
    fireEvent.change(nbPicker, { target: { value: staffWithLeave(TENANT.northbridge) } });

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Leave" }));
    const nbRequests = await screen.findByRole("list", { name: "Leave requests" });
    expect(screen.queryByText(/Please choose a date with shift cover\./)).not.toBeInTheDocument();
    fireEvent.click(within(nbRequests).getByRole("button", { name: "View details" }));
    expect(
      await screen.findByText("Decision note: Please choose a date with shift cover."),
    ).toBeInTheDocument();
  });

  it("shows an approver whose leave waits for a decision, the next to begin first", async () => {
    const row = mockDb.staffLeaveRequests.find((r) => r.tenantId === TENANT.riverside)!;
    const waiting = { status: "pending", decidedByStaffProfileId: null, decidedAt: null } as const;
    mockDb.staffLeaveRequests.push(
      { ...row, ...waiting, id: "slr-late", from: "2027-03-02", to: "2027-03-02" },
      { ...row, ...waiting, id: "slr-soon", from: "2027-01-05", to: "2027-01-05" },
    );
    const admin = renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Leave" }));
    const list = await screen.findByRole("list", { name: "Leave waiting for a decision" });
    const cards = within(list).getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent("5 Jan 2027");
    expect(await within(cards[0]!).findByText("Thomas Walsh")).toBeInTheDocument();
    fireEvent.click(within(cards[0]!).getByRole("button", { name: "View details" }));
    expect(await within(list).findByText("Reason: Planned time off.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Staff member"), {
      target: { value: row.staffProfileId },
    });
    expect(await screen.findByRole("list", { name: "Leave requests" })).toBeInTheDocument();
    expect(screen.queryByText("Leave waiting for a decision")).not.toBeInTheDocument();
    admin.unmount();

    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Leave" }));
    expect(await screen.findByRole("list", { name: "Leave requests" })).toBeInTheDocument();
    expect(screen.queryByText("Leave waiting for a decision")).not.toBeInTheDocument();
  });
});
