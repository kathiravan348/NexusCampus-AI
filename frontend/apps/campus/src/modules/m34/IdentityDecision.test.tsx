import { TENANT, mockDb, roleId } from "@nexus/mocks";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

function openSession(manager: boolean, check: "none" | "staff_photo_match" = "staff_photo_match") {
  const tenant = TENANT.northbridge;
  const who = persona(tenant, "teacher");
  const staff = mockDb.roleProfiles.find(
    (row) => row.tenantId === tenant && row.kind === "staff" && row.status === "active",
  )!;
  mockDb.users.find((row) => row.id === who.userId)!.personId = staff.personId;
  const role = mockDb.roles.find((row) => row.id === roleId(tenant, "teacher"))!;
  role.permissions = role.permissions.filter(
    (permission) => permission !== "m34.proctoring.manage",
  );
  if (!role.permissions.includes("m34.flag.review")) role.permissions.push("m34.flag.review");
  if (manager) role.permissions.push("m34.proctoring.manage");

  const flag = mockDb.proctoringFlags.find(
    (row) => row.tenantId === tenant && row.review === "pending",
  )!;
  const session = mockDb.proctoringSessions.find((row) => row.id === flag.sessionId)!;
  session.identityResult = "pending";
  session.identityCheckedAt = null;
  session.identityCheckedByStaffProfileId = null;
  mockDb.proctoringSettings.find((row) => row.testId === session.testId)!.identityCheck = check;
  renderApp("/teaching/proctoring?session=" + session.id, { as: who, modules: MODULES });
  return session;
}

afterEach(() => {
  vi.restoreAllMocks();
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
});

describe("IdentityDecision", () => {
  it.each([
    ["Verified", "verified"],
    ["Not verified", "not_verified"],
  ] as const)("confirms %s only after an explicit second action", async (label, result) => {
    const session = openSession(true);
    fireEvent.click(await screen.findByRole("button", { name: label }));
    expect(mockDb.proctoringSessions.find((row) => row.id === session.id)?.identityResult).toBe(
      "pending",
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(await screen.findByRole("button", { name: label }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(await screen.findByText(/^Decided by /)).toBeVisible();
    expect(mockDb.proctoringSessions.find((row) => row.id === session.id)?.identityResult).toBe(
      result,
    );
    expect(screen.queryByRole("button", { name: label })).toBeNull();
  });

  it("shows Not required when settings disable identity checks", async () => {
    openSession(true, "none");
    expect(await screen.findByText("Not required")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Verified" })).toBeNull();
  });

  it("shows a reviewer the identity result without decision buttons", async () => {
    openSession(false);
    expect(await screen.findByText("Pending")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Verified" })).toBeNull();
    expect(await screen.findAllByRole("button", { name: "Dismiss" })).not.toHaveLength(0);
  });

  it("disables identity and flag decisions when the connection drops", async () => {
    openSession(true);
    fireEvent.click(await screen.findByRole("button", { name: "Verified" }));
    const dismiss = (await screen.findAllByRole("button", { name: "Dismiss" }))[0]!;
    const row = within(dismiss.closest("li")!);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(await screen.findByText("Connect to review")).toBeVisible();
    expect(screen.getByRole("button", { name: "Confirm decision" })).toBeDisabled();
    expect(dismiss).toBeDisabled();
    expect(row.getByRole("button", { name: "Uphold" })).toBeDisabled();
  });
});
