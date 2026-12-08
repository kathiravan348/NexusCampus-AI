import type { CoverAssignment } from "@nexus/contracts";
import { mockDb, TENANT } from "@nexus/mocks";
import { listOutbox } from "@nexus/offline";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/people/cover";
const tenant = TENANT.northbridge;
const T = { timeout: 5000 } as const;

function adminRequest() {
  const proposal = mockDb.coverProposals.find(
    (row) => row.tenantId === tenant && row.decision === "pending",
  )!;
  const requestIndex = mockDb.coverRequests.findIndex((row) => row.id === proposal.coverRequestId);
  const original = mockDb.coverRequests[requestIndex]!;
  const period = original.periods.find((row) => row.timetableSlotId === proposal.timetableSlotId)!;
  const request = { ...original, periods: [period], status: "open" as const };
  mockDb.coverRequests[requestIndex] = request;
  for (let index = mockDb.coverAssignments.length - 1; index >= 0; index--) {
    if (mockDb.coverAssignments[index]?.coverRequestId === request.id) {
      mockDb.coverAssignments.splice(index, 1);
    }
  }
  return { proposal, request, period };
}

async function openRequest(request: { readonly id: string; readonly date: string }) {
  renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
  fireEvent.change(await screen.findByLabelText("Cover date"), { target: { value: request.date } });
  const list = await screen.findByRole("list", { name: "Cover requests" });
  const sameDay = mockDb.coverRequests.filter(
    (row) => row.tenantId === tenant && row.date === request.date,
  );
  const buttons = await within(list).findAllByRole("button", { name: "View details" });
  fireEvent.click(buttons[sameDay.findIndex((row) => row.id === request.id)]!);
}

async function begin(name: string) {
  fireEvent.click(await screen.findByRole("button", { name }));
  return screen.findByRole("dialog", { name });
}

async function confirm(dialog: HTMLElement) {
  fireEvent.click(await within(dialog).findByRole("button", { name: "Confirm" }));
}

function teacherAssignment() {
  const teacher = persona(tenant, "teacher");
  const personId = mockDb.users.find((row) => row.id === teacher.userId)!.personId;
  const profile = mockDb.roleProfiles.find(
    (row) => row.tenantId === tenant && row.personId === personId && row.kind === "staff",
  )!;
  const actor = mockDb.roleProfiles.find(
    (row) => row.tenantId === tenant && row.kind === "staff" && row.id !== profile.id,
  )!;
  const base = mockDb.coverRequests.find((row) => row.tenantId === tenant)!;
  const request = {
    ...base,
    id: "cover-request-for-viewer",
    absentStaffProfileId: actor.id,
    staffLeaveRequestId: null,
    status: "covered" as const,
    periods: [base.periods[0]!],
  };
  mockDb.coverRequests.push(request);
  const period = request.periods[0]!;
  const assignment: CoverAssignment = {
    id: "cover-assigned-to-viewer",
    tenantId: tenant,
    coverRequestId: request.id,
    timetableSlotId: period.timetableSlotId,
    coverStaffProfileId: profile.id,
    assignedByStaffProfileId: actor.id,
    source: "manual",
    coverProposalId: null,
    status: "assigned",
    notifiedAt: null,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
  };
  mockDb.coverAssignments.push(assignment);
  return { teacher, request, assignment };
}

const readAssignment = (id: string) => mockDb.coverAssignments.find((row) => row.id === id);

describe("M51 cover writes", () => {
  it("only accepts after confirmation and refreshes the request's status", async () => {
    const { request, proposal } = adminRequest();
    await openRequest(request);
    const dialog = await begin("Accept");
    expect(mockDb.coverProposals.find((row) => row.id === proposal.id)?.decision).toBe("pending");
    await confirm(dialog);
    expect(await screen.findByText("Covered")).toBeInTheDocument();
    expect(await screen.findByText("Accepted")).toBeInTheDocument();
    expect(await screen.findByText("From AI proposal")).toBeInTheDocument();
  });

  it("excludes the absent and suggested staff from the override picker", async () => {
    const { request, proposal } = adminRequest();
    await openRequest(request);
    const dialog = await begin("Override");
    const picker = await within(dialog).findByLabelText<HTMLSelectElement>("Cover staff member");
    const options = Array.from(picker.options).map((option) => option.value);
    expect(options).not.toContain(request.absentStaffProfileId);
    expect(options).not.toContain(proposal.proposedStaffProfileId);
    const chosen = options[1]!;
    expect(chosen).toBeTruthy();
    fireEvent.change(picker, { target: { value: chosen } });

    const index = mockDb.coverRequests.findIndex((row) => row.id === request.id);
    mockDb.coverRequests[index] = { ...request, absentStaffProfileId: chosen };
    await confirm(dialog);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Check your cover choices and try again.",
    );
    mockDb.coverRequests[index] = request;

    await confirm(dialog);
    expect(await screen.findByText("Overridden")).toBeInTheDocument();
    expect(await screen.findByText("Assigned by hand")).toBeInTheDocument();
    const assignment = mockDb.coverAssignments.find((row) => row.coverRequestId === request.id);
    expect(assignment?.coverStaffProfileId).toBe(chosen);
  });

  it("limits overrides to proposal staff and disables manual assignment without M47 access", async () => {
    const { request, proposal, period } = adminRequest();
    for (const [index, role] of mockDb.roles.entries()) {
      if (role.tenantId !== tenant) continue;
      mockDb.roles[index] = {
        ...role,
        permissions: role.permissions.filter((permission) => permission !== "m47.staff.read"),
      };
    }
    const excluded = [request.absentStaffProfileId, proposal.proposedStaffProfileId];
    const otherStaff = mockDb.roleProfiles.find(
      (row) => row.tenantId === tenant && row.kind === "staff" && !excluded.includes(row.id),
    )!;
    request.periods.push({ ...period, timetableSlotId: "cover-period-without-proposal" });
    mockDb.coverProposals.push({
      ...proposal,
      id: "cover-proposal-alternate-staff",
      proposedStaffProfileId: otherStaff.id,
      decision: "accepted",
      decidedAt: proposal.createdAt,
      decidedByStaffProfileId: otherStaff.id,
    });
    await openRequest(request);
    expect(await screen.findByText(/Assign by hand requires access/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Assign by hand" })).toBeDisabled();
    const dialog = await begin("Override");
    const picker = await within(dialog).findByLabelText<HTMLSelectElement>("Cover staff member");
    expect(Array.from(picker.options, (option) => option.value)).toEqual(["", otherStaff.id]);
  });

  it("assigns a period without a proposal by hand after confirmation", async () => {
    const { request, period } = adminRequest();
    for (let index = mockDb.coverProposals.length - 1; index >= 0; index--) {
      if (mockDb.coverProposals[index]?.coverRequestId === request.id) {
        mockDb.coverProposals.splice(index, 1);
      }
    }
    await openRequest(request);
    const button = await screen.findByRole("button", { name: "Assign by hand" });
    await waitFor(() => expect(button).toBeEnabled(), T);
    const dialog = await begin("Assign by hand");
    const periodPicker = await within(dialog).findByLabelText<HTMLSelectElement>("Period");
    expect(periodPicker.value).toBe(period.timetableSlotId);
    const staffPicker =
      await within(dialog).findByLabelText<HTMLSelectElement>("Cover staff member");
    const value = staffPicker.options[1]!.value;
    fireEvent.change(staffPicker, { target: { value } });
    expect(mockDb.coverAssignments.some((row) => row.coverRequestId === request.id)).toBe(false);
    await confirm(dialog);
    expect(await screen.findByText("Assigned by hand")).toBeInTheDocument();
    expect(mockDb.coverAssignments.find((row) => row.coverRequestId === request.id)).toMatchObject({
      coverStaffProfileId: value,
      timetableSlotId: period.timetableSlotId,
    });
  });

  it("shows a conflict if another manager fills the period before confirmation", async () => {
    const { request, period, proposal } = adminRequest();
    const base = mockDb.coverAssignments.find((row) => row.tenantId === tenant)!;
    await openRequest(request);
    const dialog = await begin("Accept");
    const assigned: CoverAssignment = {
      ...base,
      id: "cover-concurrent-assign",
      coverRequestId: request.id,
      timetableSlotId: period.timetableSlotId,
      coverStaffProfileId: proposal.proposedStaffProfileId,
      source: "manual",
      coverProposalId: null,
      status: "assigned",
    };
    mockDb.coverAssignments.push(assigned);
    await confirm(dialog);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "This cover record has changed. Refresh and try again.",
    );
  });

  it("notifies only once and asks before cancelling", async () => {
    const { request, assignment } = teacherAssignment();
    const row = readAssignment(assignment.id)!;
    const index = mockDb.coverAssignments.indexOf(row);
    const unnotified = { ...row, notifiedAt: null };
    mockDb.coverAssignments[index] = unnotified;
    await openRequest(request);
    const notify = (await screen.findAllByRole("button", { name: "Notify" }))[0]!;

    // A second client can notify the substitute after this client reads the assignment.
    const notifiedAt = new Date().toISOString();
    mockDb.coverAssignments[index] = { ...unnotified, notifiedAt };
    fireEvent.click(notify);
    expect(await screen.findByRole("alert")).toHaveTextContent("Already notified");
    expect(readAssignment(assignment.id)?.notifiedAt).toBe(notifiedAt);

    mockDb.coverAssignments[index] = unnotified;
    fireEvent.click(notify);
    expect(await screen.findByText("Already notified")).toBeInTheDocument();
    expect(notify).not.toBeInTheDocument();

    const cancel = (await screen.findAllByRole("button", { name: "Cancel assignment" }))[0]!;
    fireEvent.click(cancel);
    const dialog = await screen.findByRole("dialog", { name: "Cancel assignment" });
    expect(readAssignment(assignment.id)?.status).toBe("assigned");
    await confirm(dialog);
    await waitFor(() => expect(readAssignment(assignment.id)?.status).toBe("cancelled"), T);
  });

  it("lets the covering teacher complete their own assignment online", async () => {
    const { teacher, request, assignment } = teacherAssignment();
    renderApp(route, { as: teacher, modules: MODULES });
    fireEvent.change(await screen.findByLabelText("Cover date"), {
      target: { value: request.date },
    });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "My cover" }));
    const button = await screen.findByRole("button", { name: "Mark done" });
    await waitFor(() => expect(button).toBeEnabled(), T);
    fireEvent.click(button);
    expect(await screen.findByText("Done")).toBeInTheDocument();
    expect(readAssignment(assignment.id)?.status).toBe("done");
  });

  it("queues only once offline and sends exactly one completion on reconnect", async () => {
    const { teacher, request, assignment } = teacherAssignment();
    const db = freshDb();
    const scope = { tenantId: tenant, userId: teacher.userId };
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetch = vi.spyOn(globalThis, "fetch");
    const donePath = `/cover-assignments/${assignment.id}/done`;
    const doneCalls = () =>
      fetch.mock.calls.filter(([input]) =>
        (input instanceof Request ? input.url : String(input)).endsWith(donePath),
      );
    try {
      renderApp(route, { as: teacher, modules: MODULES, db });
      fireEvent.change(await screen.findByLabelText("Cover date"), {
        target: { value: request.date },
      });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "My cover" }));
      const button = await screen.findByRole("button", { name: "Mark done" });
      await waitFor(() => expect(button).toBeEnabled(), T);

      online.mockReturnValue(false);
      act(() => window.dispatchEvent(new Event("offline")));
      expect(await screen.findByText(/Previously loaded cover information/)).toBeInTheDocument();
      fireEvent.click(button);
      fireEvent.click(button);
      const queued = "Queued — sends when you are back online";
      expect(await screen.findByText(queued)).toBeInTheDocument();
      expect(button).toBeDisabled();
      await act(async () => {
        const entries = await listOutbox(db, scope);
        expect(entries.filter((entry) => entry.operation === "cover.done")).toHaveLength(1);
      });
      expect(doneCalls()).toHaveLength(0);

      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Cover requests" }));
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "My cover" }));
      expect(await screen.findByText(queued)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Mark done" })).toBeDisabled();

      online.mockReturnValue(true);
      act(() => window.dispatchEvent(new Event("online")));
      expect(await screen.findByText("Done", {}, T)).toBeInTheDocument();
      expect(readAssignment(assignment.id)?.status).toBe("done");
      expect(doneCalls()).toHaveLength(1);
    } finally {
      fetch.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });
});
