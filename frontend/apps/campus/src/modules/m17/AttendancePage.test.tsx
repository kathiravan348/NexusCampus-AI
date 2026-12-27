import { TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

/** The class that the teacher leads. */
function ledClass(): string {
  const { userId } = persona(TENANT.riverside, "teacher");
  const personId = mockDb.users.find((row) => row.id === userId)!.personId;
  const own = mockDb.roleProfiles.filter((row) => row.personId === personId).map((row) => row.id);
  return mockDb.classGroups.find((row) => own.includes(row.homeroomStaffProfileId ?? ""))!.id;
}

describe("AttendancePage", () => {
  it("opens the selected class session from the attendance menu route", async () => {
    const session = mockDb.attendanceSessions.find(
      (row) =>
        row.tenantId === TENANT.riverside && row.status === "open" && row.classGroupId !== null,
    )!;
    renderApp("/attendance", { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "Attendance" })).toBeVisible();
    const group = await screen.findByLabelText("Class group");
    fireEvent.change(group, { target: { value: session.classGroupId } });
    const sessions = await screen.findByRole("heading", { name: "Attendance sessions" });
    const list = within(sessions.parentElement!);
    fireEvent.click((await list.findAllByRole("button", { name: /Open/ }))[0]!);
    expect(await screen.findByRole("heading", { name: "Roll call" })).toBeVisible();
    expect(screen.getByTestId("last-synced")).toBeVisible();
  });

  it("starts a class teacher with their own class", async () => {
    renderApp("/attendance", { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    await waitFor(() => expect(screen.getByLabelText("Class group")).toHaveValue(ledClass()));
  });

  it("creates a dated roll and rejects submission before marking", async () => {
    const example = mockDb.attendanceSessions.find(
      (s) => s.tenantId === TENANT.riverside && s.classGroupId && s.status === "open",
    )!;
    const day = new Date(example.date);
    day.setUTCDate(day.getUTCDate() + 14);
    const date = day.toISOString().slice(0, 10);
    renderApp("/attendance?group=" + example.classGroupId, {
      as: persona(TENANT.riverside, "teacher"),
      modules: MODULES,
    });
    fireEvent.click(await screen.findByRole("button", { name: "New session" }));
    fireEvent.change(await screen.findByLabelText("Session date"), { target: { value: date } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const submit = await screen.findByRole("button", { name: "Submit roll call" });
    fireEvent.click(submit);
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Submit roll call" }),
    );
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(
      mockDb.attendanceSessions.find(
        (s) => s.classGroupId === example.classGroupId && s.date === date,
      )?.status,
    ).toBe("open");
  });

  it("denies the attendance route to a guardian", async () => {
    renderApp("/attendance", { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Attendance" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark all present" })).not.toBeInTheDocument();
  });
});
